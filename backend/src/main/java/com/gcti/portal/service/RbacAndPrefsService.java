package com.gcti.portal.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.gcti.portal.dto.RbacDtos.AffiliationMajorDto;
import com.gcti.portal.dto.RbacDtos.AffiliationSubDto;
import com.gcti.portal.dto.RbacDtos.ExternalResourceConnectorDto;
import com.gcti.portal.dto.RbacDtos.MyPermissionsResponse;
import com.gcti.portal.dto.RbacDtos.RbacPermissionRowDto;
import com.gcti.portal.dto.RbacDtos.UnusedResourceConnectorsResponse;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import javax.annotation.PostConstruct;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class RbacAndPrefsService {

    private static final String RBAC_SETTING_KEY = "rbac.matrix";
    private static final String AFFILIATIONS_SETTING_KEY = "affiliations.catalog";

    private final JdbcTemplate jdbc;
    private final AuditService auditService;
    private final ObjectMapper mapper = new ObjectMapper();

    public static class ResolvedAffiliation {
        public String majorId = "";
        public String majorName = "";
        public AffiliationSubDto sub;
        public boolean superAdmin;
    }

    public RbacAndPrefsService(JdbcTemplate jdbc, AuditService auditService) {
        this.jdbc = jdbc;
        this.auditService = auditService;
    }

    @PostConstruct
    public void initAffiliationsAndMigrateUsers() {
        try {
            ensureCatalogSeededAndUsersMigrated();
        } catch (Exception ignored) {
        }
    }

    public static List<RbacPermissionRowDto> defaultMatrix() {
        return Arrays.asList(
            new RbacPermissionRowDto("dashboard", "대시보드", "홈", true, true, true, true),
            new RbacPermissionRowDto("ccp", "실시간 CCP · 미니 위젯", "홈", true, true, true, true),
            new RbacPermissionRowDto("unified", "통합 생성 · 삭제 (일괄 프로비저닝)", "프로비저닝", true, true, false, false),
            new RbacPermissionRowDto("provision.read", "내선 · CTI 조회 / OXE 스크립트 생성", "프로비저닝", true, true, false, false),
            new RbacPermissionRowDto("provision.write", "내선 · CTI Config 생성 / 삭제 실행", "프로비저닝", true, true, false, false),
            new RbacPermissionRowDto("person.read", "상담사 조회 (소속 센터 확인)", "프로비저닝", true, true, true, false),
            new RbacPermissionRowDto("person.manage", "상담사 등록 / 수정 / 삭제", "프로비저닝", true, true, false, false),
            new RbacPermissionRowDto("agentgroup.manage", "Agent Group 상담사 배정", "프로비저닝", true, true, false, false),
            new RbacPermissionRowDto("ap.read", "AP 정보 조회 (AP 연동 · 상세 정보)", "프로비저닝", true, true, false, false),
            new RbacPermissionRowDto("media.read", "녹취(Recsee) · STT 채널/계정 조회", "프로비저닝", true, true, false, false),
            new RbacPermissionRowDto("media.write", "녹취(Recsee) · STT 채널/계정 생성/수정/삭제", "프로비저닝", true, true, false, false),
            new RbacPermissionRowDto("dialplan.read", "선번장 조회 / 내보내기", "센터 관리", true, true, false, true),
            new RbacPermissionRowDto("dialplan.write", "선번장 편집 / 가져오기 / 복원", "센터 관리", true, true, false, false),
            new RbacPermissionRowDto("lookup", "통합 조회 (정합성 감사 포함)", "점검", true, true, false, true),
            new RbacPermissionRowDto("unused.read", "미사용 일수 표시 (통합 조회 권한 시 미사용 자원 메뉴 포함)", "점검", true, true, false, false),
            new RbacPermissionRowDto("snapshots.read", "스냅샷 조회 · Diff 비교", "점검", true, true, false, false),
            new RbacPermissionRowDto("snapshots.restore", "스냅샷 캡처 · 삭제 · Config 실복원", "점검", true, false, false, false),
            new RbacPermissionRowDto("person.temp_grant", "임시 수정 권한 부여 · 요청 관리 (Person First/User Name)", "관리", true, false, false, false),
            new RbacPermissionRowDto("audit", "운영 감사 로그 열람", "관리", true, false, false, false),
            new RbacPermissionRowDto("admin.users", "계정 · 소속 관리 (슈퍼계정 전용)", "관리", true, false, false, false),
            new RbacPermissionRowDto("admin.infra", "포탈 관리 · 연결 / 미사용 자원 설정 (슈퍼계정 전용)", "관리", true, false, false, false)
        );
    }

    private static Map<String, Boolean> permsMapFromMatrix(List<RbacPermissionRowDto> matrix, String roleCol) {
        Map<String, Boolean> m = new LinkedHashMap<>();
        for (RbacPermissionRowDto row : matrix) {
            if (row.key.startsWith("admin.")) continue;
            boolean val = "operator".equals(roleCol)
                    ? row.operator
                    : "staff".equals(roleCol)
                            ? row.staff
                            : row.viewer;
            m.put(row.key, val);
        }
        return m;
    }

    public static List<AffiliationMajorDto> defaultAffiliations() {
        List<RbacPermissionRowDto> defMat = defaultMatrix();
        return defaultAffiliationsFromMatrix(defMat);
    }

    private static List<AffiliationMajorDto> defaultAffiliationsFromMatrix(List<RbacPermissionRowDto> matrix) {
        List<AffiliationMajorDto> majors = new ArrayList<>();

        AffiliationSubDto dsSupport = new AffiliationSubDto(
                "ds_support", "DS지원팀", "운영자", false, permsMapFromMatrix(matrix, "operator"));
        AffiliationSubDto manager = new AffiliationSubDto(
                "manager", "매니저", "센터 담당자", true, permsMapFromMatrix(matrix, "staff"));
        majors.add(new AffiliationMajorDto("lb_ucess", "LBUcess", new ArrayList<>(Arrays.asList(dsSupport, manager))));

        Map<String, Boolean> partnerPerms = new LinkedHashMap<>();
        for (RbacPermissionRowDto row : matrix) {
            if (row.key.startsWith("admin.")) continue;
            partnerPerms.put(row.key, "dashboard".equals(row.key) || "ccp".equals(row.key)
                    || "dialplan.read".equals(row.key) || "lookup".equals(row.key));
        }
        AffiliationSubDto partnerDefault = new AffiliationSubDto(
                "partner_default", "일반 협력사", "", false, partnerPerms);
        majors.add(new AffiliationMajorDto("partner", "협력사", new ArrayList<>(Arrays.asList(partnerDefault))));

        AffiliationSubDto etcDefault = new AffiliationSubDto(
                "etc_default", "일반", "", false, permsMapFromMatrix(matrix, "viewer"));
        majors.add(new AffiliationMajorDto("etc", "기타", new ArrayList<>(Arrays.asList(etcDefault))));

        return majors;
    }

    private synchronized void ensureCatalogSeededAndUsersMigrated() {
        List<String> existing = jdbc.query(
                "SELECT setting_value::text FROM portal_settings WHERE setting_key = ?",
                (rs, rn) -> rs.getString(1), AFFILIATIONS_SETTING_KEY);
        if (existing.isEmpty()) {
            List<RbacPermissionRowDto> mat = getMatrix();
            List<AffiliationMajorDto> seeded = defaultAffiliationsFromMatrix(mat);
            try {
                String json = mapper.writeValueAsString(seeded);
                jdbc.update(
                        "INSERT INTO portal_settings (setting_key, setting_value, updated_by, updated_at) "
                        + "VALUES (?, ?::jsonb, 'system', NOW()) ON CONFLICT (setting_key) DO NOTHING",
                        AFFILIATIONS_SETTING_KEY, json);
            } catch (Exception ignored) {
            }
        }
        // Migrate legacy role-only users without affiliation_sub_id (except admin superuser)
        jdbc.update(
                "UPDATE users SET affiliation_major_id = CASE "
                + "WHEN UPPER(role) IN ('OPERATOR', 'STAFF') THEN 'lb_ucess' "
                + "ELSE 'etc' END, "
                + "affiliation_sub_id = CASE "
                + "WHEN UPPER(role) = 'OPERATOR' THEN 'ds_support' "
                + "WHEN UPPER(role) = 'STAFF' THEN 'manager' "
                + "ELSE 'etc_default' END "
                + "WHERE (affiliation_sub_id IS NULL OR affiliation_sub_id = '') "
                + "AND LOWER(username) <> 'admin' AND UPPER(role) <> 'ADMIN'");
    }

    public List<AffiliationMajorDto> getAffiliations() {
        List<String> rows = jdbc.query(
                "SELECT setting_value::text FROM portal_settings WHERE setting_key = ?",
                (rs, rn) -> rs.getString(1), AFFILIATIONS_SETTING_KEY);
        if (rows.isEmpty()) {
            ensureCatalogSeededAndUsersMigrated();
            rows = jdbc.query(
                    "SELECT setting_value::text FROM portal_settings WHERE setting_key = ?",
                    (rs, rn) -> rs.getString(1), AFFILIATIONS_SETTING_KEY);
        }
        if (rows.isEmpty()) return defaultAffiliations();
        try {
            List<AffiliationMajorDto> list = mapper.readValue(rows.get(0), new TypeReference<List<AffiliationMajorDto>>() {});
            if (list == null || list.isEmpty()) return defaultAffiliations();
            for (AffiliationMajorDto m : list) {
                if (m.subs == null) m.subs = new ArrayList<>();
                for (AffiliationSubDto s : m.subs) {
                    if (s.permissions == null) s.permissions = new LinkedHashMap<>();
                    sanitizeSubPermissions(s);
                }
            }
            return list;
        } catch (Exception ex) {
            return defaultAffiliations();
        }
    }

    private static void sanitizeSubPermissions(AffiliationSubDto sub) {
        Map<String, Boolean> normalized = new LinkedHashMap<>();
        List<RbacPermissionRowDto> def = defaultMatrix();
        for (RbacPermissionRowDto row : def) {
            if (row.key.startsWith("admin.")) continue;
            boolean val;
            if (sub.permissions != null && sub.permissions.containsKey(row.key)) {
                val = Boolean.TRUE.equals(sub.permissions.get(row.key));
            } else if ("unified".equals(row.key) && sub.permissions != null) {
                val = !sub.centerScoped && Boolean.TRUE.equals(sub.permissions.get("provision.read"));
            } else if ("ap.read".equals(row.key) && sub.permissions != null) {
                val = !sub.centerScoped && Boolean.TRUE.equals(sub.permissions.get("person.manage"));
            } else if ("media.read".equals(row.key) && sub.permissions != null) {
                val = Boolean.TRUE.equals(sub.permissions.get("provision.read"));
            } else if ("media.write".equals(row.key) && sub.permissions != null) {
                val = Boolean.TRUE.equals(sub.permissions.get("provision.write"));
            } else if ("unused.read".equals(row.key) && sub.permissions != null) {
                val = !sub.centerScoped && Boolean.TRUE.equals(sub.permissions.get("provision.read"));
            } else {
                val = false;
            }
            if ("person.temp_grant".equals(row.key) && sub.centerScoped) {
                val = false;
            }
            normalized.put(row.key, val);
        }
        sub.permissions = normalized;
    }

    @Transactional
    public List<AffiliationMajorDto> saveAffiliations(List<AffiliationMajorDto> incoming) {
        if (incoming == null || incoming.isEmpty()) {
            throw new IllegalArgumentException("최소 1개 이상의 대분류 소속이 필요합니다.");
        }
        List<AffiliationMajorDto> previous = getAffiliations();
        List<AffiliationMajorDto> clean = new ArrayList<>();
        Set<String> majorIds = new HashSet<>();
        Set<String> subIds = new HashSet<>();

        for (AffiliationMajorDto mIn : incoming) {
            if (mIn == null) continue;
            String mName = mIn.name != null ? mIn.name.trim() : "";
            if (mName.isEmpty()) {
                throw new IllegalArgumentException("대분류 소속 이름을 입력하세요.");
            }
            String mId = (mIn.id != null && !mIn.id.trim().isEmpty())
                    ? mIn.id.trim()
                    : "grp_" + UUID.randomUUID().toString().substring(0, 8);
            while (majorIds.contains(mId)) {
                mId = "grp_" + UUID.randomUUID().toString().substring(0, 8);
            }
            majorIds.add(mId);

            AffiliationMajorDto mOut = new AffiliationMajorDto();
            mOut.id = mId;
            mOut.name = mName;
            mOut.subs = new ArrayList<>();

            if (mIn.subs != null) {
                for (AffiliationSubDto sIn : mIn.subs) {
                    if (sIn == null) continue;
                    String sName = sIn.name != null ? sIn.name.trim() : "";
                    if (sName.isEmpty()) {
                        throw new IllegalArgumentException("소분류 소속 이름을 입력하세요. (" + mName + ")");
                    }
                    String sId = (sIn.id != null && !sIn.id.trim().isEmpty())
                            ? sIn.id.trim()
                            : "sub_" + UUID.randomUUID().toString().substring(0, 8);
                    while (subIds.contains(sId)) {
                        sId = "sub_" + UUID.randomUUID().toString().substring(0, 8);
                    }
                    subIds.add(sId);

                    AffiliationSubDto sOut = new AffiliationSubDto();
                    sOut.id = sId;
                    sOut.name = sName;
                    sOut.description = sIn.description != null ? sIn.description.trim() : "";
                    sOut.centerScoped = sIn.centerScoped;
                    sOut.permissions = sIn.permissions != null ? new LinkedHashMap<>(sIn.permissions) : new LinkedHashMap<>();
                    sanitizeSubPermissions(sOut);
                    mOut.subs.add(sOut);
                }
            }
            clean.add(mOut);
        }

        if (subIds.isEmpty()) {
            throw new IllegalArgumentException("최소 1개 이상의 소분류 소속이 필요합니다.");
        }

        // Verify no existing users reference deleted sub-affiliations
        for (AffiliationMajorDto oldMajor : previous) {
            for (AffiliationSubDto oldSub : oldMajor.subs) {
                if (!subIds.contains(oldSub.id)) {
                    Integer assignedCnt = jdbc.queryForObject(
                            "SELECT COUNT(*) FROM users WHERE affiliation_sub_id = ?",
                            Integer.class, oldSub.id);
                    if (assignedCnt != null && assignedCnt > 0) {
                        throw new IllegalArgumentException(
                                "'" + oldMajor.name + " · " + oldSub.name + "' 소속에 배정된 계정이 "
                                + assignedCnt + "명 있어 삭제할 수 없습니다. 먼저 계정의 소속을 변경하세요.");
                    }
                }
            }
        }

        try {
            String json = mapper.writeValueAsString(clean);
            String op = auditService.currentUsername();
            jdbc.update(
                "INSERT INTO portal_settings (setting_key, setting_value, updated_by, updated_at) "
                + "VALUES (?, ?::jsonb, ?, NOW()) "
                + "ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value, updated_by = EXCLUDED.updated_by, updated_at = NOW()",
                AFFILIATIONS_SETTING_KEY, json, op);

            // Propagate major_id, derived role, and centerScoped policy to assigned users
            for (AffiliationMajorDto m : clean) {
                for (AffiliationSubDto s : m.subs) {
                    String compatRole = deriveCompatRole(s);
                    jdbc.update(
                            "UPDATE users SET affiliation_major_id = ?, role = ?, restrict_to_assigned = ?, updated_at = NOW() "
                            + "WHERE affiliation_sub_id = ? AND LOWER(username) <> 'admin' AND UPPER(role) <> 'ADMIN'",
                            m.id, compatRole, s.centerScoped, s.id);
                }
            }

            auditService.recordSimple("UPDATE", "Portal", "Affiliation", AFFILIATIONS_SETTING_KEY, "", "",
                    "소속 분류 및 권한 설정 저장 (대분류 " + clean.size() + "개, 소분류 " + subIds.size() + "개)");
        } catch (IllegalArgumentException ex) {
            throw ex;
        } catch (Exception ex) {
            throw new IllegalStateException("소속 설정 저장 실패: " + ex.getMessage(), ex);
        }
        return clean;
    }

    public static String deriveCompatRole(AffiliationSubDto sub) {
        if (sub == null) return "VIEWER";
        if (sub.centerScoped) return "STAFF";
        Map<String, Boolean> p = sub.permissions;
        if (p != null && (Boolean.TRUE.equals(p.get("provision.read"))
                || Boolean.TRUE.equals(p.get("provision.write"))
                || Boolean.TRUE.equals(p.get("person.manage"))
                || Boolean.TRUE.equals(p.get("dialplan.write"))
                || Boolean.TRUE.equals(p.get("lookup"))
                || Boolean.TRUE.equals(p.get("snapshots.read"))
                || Boolean.TRUE.equals(p.get("person.temp_grant")))) {
            return "OPERATOR";
        }
        return "VIEWER";
    }

    public ResolvedAffiliation resolveSubById(String subId) {
        List<AffiliationMajorDto> catalog = getAffiliations();
        if (subId != null && !subId.trim().isEmpty()) {
            String target = subId.trim();
            for (AffiliationMajorDto m : catalog) {
                for (AffiliationSubDto s : m.subs) {
                    if (s.id.equalsIgnoreCase(target)) {
                        ResolvedAffiliation res = new ResolvedAffiliation();
                        res.majorId = m.id;
                        res.majorName = m.name;
                        res.sub = s;
                        return res;
                    }
                }
            }
        }
        return null;
    }

    public ResolvedAffiliation resolveAffiliationForUser(
            String username, String role, String majorId, String subId) {
        if ("admin".equalsIgnoreCase(username) || "ADMIN".equalsIgnoreCase(role)) {
            ResolvedAffiliation res = new ResolvedAffiliation();
            res.superAdmin = true;
            res.majorId = "system";
            res.majorName = "시스템";
            res.sub = new AffiliationSubDto("super_admin", "관리자", "", false, new LinkedHashMap<>());
            return res;
        }
        ResolvedAffiliation hit = resolveSubById(subId);
        if (hit != null) return hit;

        String fallbackSub = "STAFF".equalsIgnoreCase(role)
                ? "manager"
                : "OPERATOR".equalsIgnoreCase(role)
                        ? "ds_support"
                        : "etc_default";
        hit = resolveSubById(fallbackSub);
        if (hit != null) return hit;

        List<AffiliationMajorDto> catalog = getAffiliations();
        for (AffiliationMajorDto m : catalog) {
            if (!m.subs.isEmpty()) {
                ResolvedAffiliation res = new ResolvedAffiliation();
                res.majorId = m.id;
                res.majorName = m.name;
                res.sub = m.subs.get(0);
                return res;
            }
        }
        ResolvedAffiliation empty = new ResolvedAffiliation();
        empty.majorId = "etc";
        empty.majorName = "기타";
        empty.sub = new AffiliationSubDto("etc_default", "일반", "", false, new LinkedHashMap<>());
        return empty;
    }

    public List<RbacPermissionRowDto> getMatrix() {
        List<RbacPermissionRowDto> defaults = defaultMatrix();
        List<String> rows = jdbc.query(
                "SELECT setting_value::text FROM portal_settings WHERE setting_key = ?",
                (rs, rn) -> rs.getString(1), RBAC_SETTING_KEY);
        if (rows.isEmpty()) return defaults;

        try {
            JsonNode arr = mapper.readTree(rows.get(0));
            Map<String, JsonNode> byKey = new LinkedHashMap<>();
            if (arr != null && arr.isArray()) {
                for (JsonNode s : arr) {
                    if (s != null && s.has("key") && !s.get("key").asText("").isEmpty()) {
                        byKey.put(s.get("key").asText(), s);
                    }
                }
            }
            List<RbacPermissionRowDto> merged = new ArrayList<>();
            for (RbacPermissionRowDto def : defaults) {
                JsonNode hit = byKey.get(def.key);
                if (hit != null) {
                    def.admin = true;
                    if (def.key.startsWith("admin.")) {
                        def.operator = false;
                        def.staff = false;
                        def.viewer = false;
                    } else if ("person.temp_grant".equals(def.key)) {
                        if (hit.has("operator")) def.operator = hit.get("operator").asBoolean(def.operator);
                        def.staff = false;
                        def.viewer = false;
                    } else {
                        if (hit.has("operator")) def.operator = hit.get("operator").asBoolean(def.operator);
                        if (hit.has("staff")) def.staff = hit.get("staff").asBoolean(def.staff);
                        if (hit.has("viewer")) def.viewer = hit.get("viewer").asBoolean(def.viewer);
                    }
                }
                merged.add(def);
            }
            return merged;
        } catch (Exception ex) {
            return defaults;
        }
    }

    @Transactional
    public List<RbacPermissionRowDto> saveMatrix(List<RbacPermissionRowDto> incoming) {
        List<RbacPermissionRowDto> defaults = defaultMatrix();
        Map<String, RbacPermissionRowDto> incomingMap = new LinkedHashMap<>();
        if (incoming != null) {
            for (RbacPermissionRowDto r : incoming) {
                if (r != null && r.key != null) incomingMap.put(r.key, r);
            }
        }
        for (RbacPermissionRowDto def : defaults) {
            RbacPermissionRowDto hit = incomingMap.get(def.key);
            if (hit != null && !def.key.startsWith("admin.")) {
                def.operator = hit.operator;
                if ("person.temp_grant".equals(def.key)) {
                    def.staff = false;
                    def.viewer = false;
                } else {
                    def.staff = hit.staff;
                    def.viewer = hit.viewer;
                }
            }
            def.admin = true;
        }
        try {
            String json = mapper.writeValueAsString(defaults);
            String op = auditService.currentUsername();
            jdbc.update(
                "INSERT INTO portal_settings (setting_key, setting_value, updated_by, updated_at) "
                + "VALUES (?, ?::jsonb, ?, NOW()) "
                + "ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value, updated_by = EXCLUDED.updated_by, updated_at = NOW()",
                RBAC_SETTING_KEY, json, op);
            auditService.recordSimple("UPDATE", "Portal", "RBAC", RBAC_SETTING_KEY, "", "", "역할별 기능 공개 범위 매트릭스 저장");
        } catch (Exception ex) {
            throw new IllegalStateException("권한 매트릭스 저장 실패: " + ex.getMessage(), ex);
        }
        return defaults;
    }

    private static class UserAccessInfo {
        String username = "";
        String role = "VIEWER";
        String affiliationMajorId = "";
        String affiliationSubId = "";
        boolean allowAgentGroup = false;
        boolean allowApInfo = false;
        boolean allowUnusedRead = false;
        Map<String, Boolean> overrides = new LinkedHashMap<>();
        ResolvedAffiliation resolved;
    }

    private Map<String, Boolean> parseOverrides(String rawJson) {
        Map<String, Boolean> out = new LinkedHashMap<>();
        if (rawJson == null || rawJson.trim().isEmpty()) return out;
        try {
            Map<String, Object> raw = mapper.readValue(rawJson, new TypeReference<LinkedHashMap<String, Object>>() {});
            if (raw != null) {
                for (Map.Entry<String, Object> e : raw.entrySet()) {
                    if (e.getKey() != null && e.getValue() instanceof Boolean) {
                        out.put(e.getKey(), (Boolean) e.getValue());
                    }
                }
            }
        } catch (Exception ignored) {
        }
        return out;
    }

    private UserAccessInfo currentUserAccess() {
        UserAccessInfo info = new UserAccessInfo();
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null || auth.getPrincipal() == null) return info;
        String uname = String.valueOf(auth.getPrincipal());
        if (!uname.isEmpty() && !"anonymousUser".equals(uname)) {
            List<UserAccessInfo> found = jdbc.query(
                    "SELECT username, role, affiliation_major_id, affiliation_sub_id, allow_agent_group, allow_ap_info, allow_unused_read, permission_overrides::text, is_active, deleted_at FROM users WHERE username = ?",
                    (rs, rn) -> {
                        UserAccessInfo u = new UserAccessInfo();
                        u.username = rs.getString("username");
                        boolean active = rs.getBoolean("is_active");
                        java.sql.Timestamp deletedAt = rs.getTimestamp("deleted_at");
                        if (!active || deletedAt != null) {
                            u.role = "DISABLED";
                            u.allowAgentGroup = false;
                            u.allowApInfo = false;
                            u.allowUnusedRead = false;
                        } else {
                            String r = rs.getString("role");
                            u.role = r != null ? r.trim().toUpperCase(Locale.ROOT) : "VIEWER";
                            u.affiliationMajorId = rs.getString("affiliation_major_id");
                            u.affiliationSubId = rs.getString("affiliation_sub_id");
                            u.allowAgentGroup = rs.getBoolean("allow_agent_group");
                            u.allowApInfo = rs.getBoolean("allow_ap_info");
                            u.allowUnusedRead = rs.getBoolean("allow_unused_read");
                            u.overrides = parseOverrides(rs.getString("permission_overrides"));
                            u.resolved = resolveAffiliationForUser(u.username, u.role, u.affiliationMajorId, u.affiliationSubId);
                        }
                        return u;
                    }, uname);
            if (!found.isEmpty()) return found.get(0);
        }
        for (GrantedAuthority ga : auth.getAuthorities()) {
            String a = ga.getAuthority();
            if (a != null && a.startsWith("ROLE_")) {
                info.role = a.substring(5).toUpperCase(Locale.ROOT);
                info.resolved = resolveAffiliationForUser(info.username, info.role, "", "");
                return info;
            }
        }
        info.resolved = resolveAffiliationForUser(info.username, info.role, "", "");
        return info;
    }

    public String currentRole() {
        return currentUserAccess().role;
    }

    public MyPermissionsResponse getMyPermissions() {
        MyPermissionsResponse resp = new MyPermissionsResponse();
        UserAccessInfo access = currentUserAccess();
        resp.username = auditService.currentUsername();
        resp.role = access.role;
        resp.allowAgentGroup = access.allowAgentGroup;
        resp.allowApInfo = access.allowApInfo;
        resp.allowUnusedRead = access.allowUnusedRead;
        if (access.resolved != null) {
            resp.affiliationMajorId = access.resolved.majorId;
            resp.affiliationMajorName = access.resolved.majorName;
            resp.affiliationSubId = access.resolved.sub != null ? access.resolved.sub.id : "";
            resp.affiliationSubName = access.resolved.sub != null ? access.resolved.sub.name : "";
            resp.centerScoped = access.resolved.sub != null && access.resolved.sub.centerScoped;
        }

        List<RbacPermissionRowDto> matrix = defaultMatrix();
        boolean canManagePerson = false;
        boolean canWriteMedia = false;
        for (RbacPermissionRowDto row : matrix) {
            boolean allowed = evalAccess(row.key, access);
            resp.permissions.put(row.key, allowed);
            if ("person.manage".equals(row.key) && allowed) {
                canManagePerson = true;
            }
            if ("media.write".equals(row.key) && allowed) {
                canWriteMedia = true;
            }
        }
        if (canManagePerson) {
            resp.permissions.put("person.read", Boolean.TRUE);
        }
        if (canWriteMedia) {
            resp.permissions.put("media.read", Boolean.TRUE);
        }
        return resp;
    }

    public boolean hasPermission(String permKey) {
        if (permKey == null) return false;
        UserAccessInfo access = currentUserAccess();
        if ("DISABLED".equalsIgnoreCase(access.role)) return false;
        if ("admin".equalsIgnoreCase(access.username) || "ADMIN".equalsIgnoreCase(access.role)) return true;
        if (permKey.startsWith("admin.")) return false;
        if ("person.read".equals(permKey) && evalAccess("person.manage", access)) {
            return true;
        }
        if ("media.read".equals(permKey) && evalAccess("media.write", access)) {
            return true;
        }
        return evalAccess(permKey, access);
    }

    public void requirePermission(String permKey) {
        if (!hasPermission(permKey)) {
            throw new AccessDeniedException("해당 기능에 대한 접근 권한이 없습니다. (" + permKey + ")");
        }
    }

    public boolean isCurrentUserCenterScoped() {
        UserAccessInfo access = currentUserAccess();
        if ("DISABLED".equalsIgnoreCase(access.role)) return true;
        if ("admin".equalsIgnoreCase(access.username) || "ADMIN".equalsIgnoreCase(access.role)) return false;
        return access.resolved != null && access.resolved.sub != null && access.resolved.sub.centerScoped;
    }

    private static boolean evalAccess(String key, UserAccessInfo access) {
        if ("DISABLED".equalsIgnoreCase(access.role)) return false;
        if ("admin".equalsIgnoreCase(access.username) || "ADMIN".equalsIgnoreCase(access.role)) return true;
        if (key == null || key.startsWith("admin.")) return false;
        boolean isCenterScoped = access.resolved != null && access.resolved.sub != null && access.resolved.sub.centerScoped;
        if ("person.temp_grant".equals(key) && isCenterScoped) return false;
        if (access.overrides != null && access.overrides.containsKey(key)) {
            return Boolean.TRUE.equals(access.overrides.get(key));
        }
        if (isCenterScoped) {
            if ("agentgroup.manage".equals(key) && access.allowAgentGroup) return true;
            if ("ap.read".equals(key) && access.allowApInfo) return true;
            if ("unused.read".equals(key) && access.allowUnusedRead) return true;
        }
        if (access.resolved != null && access.resolved.sub != null && access.resolved.sub.permissions != null) {
            if (access.resolved.sub.permissions.containsKey(key)) {
                return Boolean.TRUE.equals(access.resolved.sub.permissions.get(key));
            }
            if ("media.read".equals(key) && Boolean.TRUE.equals(access.resolved.sub.permissions.get("provision.read"))) {
                return true;
            }
            if ("media.write".equals(key) && Boolean.TRUE.equals(access.resolved.sub.permissions.get("provision.write"))) {
                return true;
            }
        }
        return false;
    }

    public Map<String, Object> getUserPreferences(String username) {
        if (username == null || username.trim().isEmpty()) return new LinkedHashMap<>();
        List<String> rows = jdbc.query(
                "SELECT prefs_json::text FROM user_preferences WHERE username = ?",
                (rs, rn) -> rs.getString(1), username.trim());
        if (rows.isEmpty()) return new LinkedHashMap<>();
        try {
            return mapper.readValue(rows.get(0), new TypeReference<LinkedHashMap<String, Object>>() {});
        } catch (Exception ex) {
            return new LinkedHashMap<>();
        }
    }

    @Transactional
    public Map<String, Object> saveUserPreferences(String username, Map<String, Object> prefs) {
        if (username == null || username.trim().isEmpty()) {
            throw new IllegalArgumentException("사용자 정보가 유효하지 않습니다.");
        }
        Map<String, Object> safePrefs = prefs != null ? prefs : new LinkedHashMap<>();
        try {
            String json = mapper.writeValueAsString(safePrefs);
            jdbc.update(
                "INSERT INTO user_preferences (username, prefs_json, updated_at) VALUES (?, ?::jsonb, NOW()) "
                + "ON CONFLICT (username) DO UPDATE SET prefs_json = EXCLUDED.prefs_json, updated_at = NOW()",
                username.trim(), json);
            auditService.recordSimple("UPDATE", "Portal", "UserPrefs", username.trim(), "", "", "개인 설정·정합성·자원 기준 저장");
            return safePrefs;
        } catch (Exception ex) {
            throw new IllegalStateException("개인 설정 저장 실패: " + ex.getMessage(), ex);
        }
    }

    public UnusedResourceConnectorsResponse getUnusedResourceConnectors() {
        UnusedResourceConnectorsResponse resp = new UnusedResourceConnectorsResponse();

        ExternalResourceConnectorDto dp = new ExternalResourceConnectorDto();
        dp.id = "dialplan-db";
        dp.label = "선번장 DB (Entity · 6XX · IP-IVR · D.V.G)";
        dp.status = "CONNECTED";
        dp.detail = "PostgreSQL 로컬 선번장 데이터 기반 미사용 번호 스캔 활성";
        dp.configurable = false;
        resp.connectors.add(dp);

        List<String> configuredKeys = jdbc.query(
                "SELECT setting_key FROM portal_settings WHERE setting_key IN ('recsee.secret', 'recsee.db.secret', 'stt.secret', 'ap.secrets')",
                (rs, rn) -> rs.getString(1));
        boolean hasRecsee = configuredKeys.contains("recsee.secret");
        boolean hasRecseeDb = configuredKeys.contains("recsee.db.secret");
        boolean hasStt = configuredKeys.contains("stt.secret");
        boolean hasAp = configuredKeys.contains("ap.secrets");

        ExternalResourceConnectorDto rec = new ExternalResourceConnectorDto();
        rec.id = "rec-db";
        rec.label = "녹취 DB (Recsee PostgreSQL)";
        rec.status = hasRecseeDb ? "CONNECTED" : (hasRecsee || hasStt) ? "PARTIAL" : "PLANNED";
        rec.detail = (hasRecseeDb ? "Recsee DB 읽기 연동 활성 (180일+ 내선/사용자 녹취 집계)" : "Recsee DB 미설정")
                + " · " + (hasRecsee ? "Recsee 웹 설정됨" : "Recsee 웹 미설정")
                + " · " + (hasStt ? "Voistore STT 설정됨" : "STT 미설정");
        rec.configurable = true;
        resp.connectors.add(rec);

        ExternalResourceConnectorDto ap = new ExternalResourceConnectorDto();
        ap.id = "ap-db";
        ap.label = "AP 로그인 이력 (Omni AP API)";
        ap.status = hasAp ? "CONNECTED" : "PLANNED";
        ap.detail = hasAp
                ? "센터별 AP /api/agent-history 기반 로그인 이력 및 미사용 일수 연동 활성"
                : "AP 연동 계정 설정 후 센터별 로그인 이력 수집 가능";
        ap.configurable = true;
        resp.connectors.add(ap);

        return resp;
    }
}
