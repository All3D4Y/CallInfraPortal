package com.gcti.portal.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.gcti.portal.dto.RbacDtos.ExternalResourceConnectorDto;
import com.gcti.portal.dto.RbacDtos.MyPermissionsResponse;
import com.gcti.portal.dto.RbacDtos.RbacPermissionRowDto;
import com.gcti.portal.dto.RbacDtos.UnusedResourceConnectorsResponse;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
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

    private final JdbcTemplate jdbc;
    private final AuditService auditService;
    private final ObjectMapper mapper = new ObjectMapper();

    public RbacAndPrefsService(JdbcTemplate jdbc, AuditService auditService) {
        this.jdbc = jdbc;
        this.auditService = auditService;
    }

    public static List<RbacPermissionRowDto> defaultMatrix() {
        return Arrays.asList(
            new RbacPermissionRowDto("dashboard", "대시보드 (역할별 위젯)", "홈", true, true, true, true),
            new RbacPermissionRowDto("ccp", "실시간 CCP · 미니 위젯", "홈", true, true, true, true),
            new RbacPermissionRowDto("provision.read", "내선 · CTI 조회 / OXE 스크립트 생성", "프로비저닝", true, true, false, false),
            new RbacPermissionRowDto("provision.write", "내선 · CTI Config 생성 / 삭제 실행", "프로비저닝", true, true, false, false),
            new RbacPermissionRowDto("person.read", "Person 조회 (소속 센터 확인)", "프로비저닝", true, true, true, false),
            new RbacPermissionRowDto("person.manage", "Person 등록 / 수정 / 삭제", "프로비저닝", true, true, false, false),
            new RbacPermissionRowDto("agentgroup.manage", "Agent Group 상담사 배정 (계정별 ON/OFF 가능)", "프로비저닝", true, true, false, false),
            new RbacPermissionRowDto("dialplan.read", "선번장 조회 / Excel 내보내기", "센터 관리", true, true, false, true),
            new RbacPermissionRowDto("dialplan.write", "선번장 편집 / 가져오기 / 백업 복원", "센터 관리", true, true, false, false),
            new RbacPermissionRowDto("lookup", "통합 조회 · 센터 정합성 감사", "점검", true, true, false, true),
            new RbacPermissionRowDto("snapshots.read", "스냅샷 조회 · Diff 비교", "점검", true, true, false, false),
            new RbacPermissionRowDto("snapshots.restore", "스냅샷 캡처 · 삭제 · Config 실복원", "점검", true, false, false, false),
            new RbacPermissionRowDto("person.temp_grant", "임시 수정 권한 부여 · 요청 관리 (Person First/User Name)", "관리", true, false, false, false),
            new RbacPermissionRowDto("audit", "운영 감사 로그 열람", "관리", true, false, false, false),
            new RbacPermissionRowDto("admin.users", "계정 · 권한 관리 (관리자 전용)", "관리", true, false, false, false),
            new RbacPermissionRowDto("admin.infra", "인프라 · Config 연결 설정 (관리자 전용)", "관리", true, false, false, false)
        );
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
        String role = "VIEWER";
        boolean allowAgentGroup = false;
        Map<String, Boolean> overrides = new LinkedHashMap<>();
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
                    "SELECT role, allow_agent_group, permission_overrides::text, is_active, deleted_at FROM users WHERE username = ?",
                    (rs, rn) -> {
                        UserAccessInfo u = new UserAccessInfo();
                        boolean active = rs.getBoolean("is_active");
                        java.sql.Timestamp deletedAt = rs.getTimestamp("deleted_at");
                        if (!active || deletedAt != null) {
                            u.role = "DISABLED";
                            u.allowAgentGroup = false;
                        } else {
                            String r = rs.getString("role");
                            u.role = r != null ? r.trim().toUpperCase(Locale.ROOT) : "VIEWER";
                            u.allowAgentGroup = rs.getBoolean("allow_agent_group");
                            u.overrides = parseOverrides(rs.getString("permission_overrides"));
                        }
                        return u;
                    }, uname);
            if (!found.isEmpty()) return found.get(0);
        }
        for (GrantedAuthority ga : auth.getAuthorities()) {
            String a = ga.getAuthority();
            if (a != null && a.startsWith("ROLE_")) {
                info.role = a.substring(5).toUpperCase(Locale.ROOT);
                return info;
            }
        }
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

        List<RbacPermissionRowDto> matrix = getMatrix();
        boolean canManagePerson = false;
        for (RbacPermissionRowDto row : matrix) {
            boolean allowed = evalAccess(row, access);
            resp.permissions.put(row.key, allowed);
            if ("person.manage".equals(row.key) && allowed) {
                canManagePerson = true;
            }
        }
        if (canManagePerson) {
            resp.permissions.put("person.read", Boolean.TRUE);
        }
        return resp;
    }

    public boolean hasPermission(String permKey) {
        UserAccessInfo access = currentUserAccess();
        if ("ADMIN".equals(access.role)) return true;
        if (permKey != null && permKey.startsWith("admin.")) return false;
        if ("person.temp_grant".equals(permKey) && !"OPERATOR".equals(access.role)) return false;

        List<RbacPermissionRowDto> matrix = getMatrix();
        if ("person.read".equals(permKey)) {
            for (RbacPermissionRowDto row : matrix) {
                if ("person.manage".equals(row.key) && evalAccess(row, access)) return true;
            }
        }
        for (RbacPermissionRowDto row : matrix) {
            if (row.key.equals(permKey)) {
                return evalAccess(row, access);
            }
        }
        return false;
    }

    public void requirePermission(String permKey) {
        if (!hasPermission(permKey)) {
            throw new AccessDeniedException("해당 기능에 대한 접근 권한이 없습니다. (" + permKey + ")");
        }
    }

    private static boolean evalAccess(RbacPermissionRowDto row, UserAccessInfo access) {
        if ("ADMIN".equalsIgnoreCase(access.role)) return true;
        if ("DISABLED".equalsIgnoreCase(access.role)) return false;
        if (row.key != null && row.key.startsWith("admin.")) return false;
        if ("person.temp_grant".equals(row.key) && !"OPERATOR".equalsIgnoreCase(access.role)) return false;
        if (access.overrides != null && access.overrides.containsKey(row.key)) {
            return Boolean.TRUE.equals(access.overrides.get(row.key));
        }
        if (evalRole(row, access.role)) return true;
        return "agentgroup.manage".equals(row.key)
                && "STAFF".equalsIgnoreCase(access.role)
                && access.allowAgentGroup;
    }

    private static boolean evalRole(RbacPermissionRowDto row, String role) {
        if ("ADMIN".equalsIgnoreCase(role)) return true;
        if ("OPERATOR".equalsIgnoreCase(role)) return row.operator;
        if ("STAFF".equalsIgnoreCase(role)) return row.staff;
        if ("VIEWER".equalsIgnoreCase(role)) return row.viewer;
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

        ExternalResourceConnectorDto rec = new ExternalResourceConnectorDto();
        rec.id = "rec-db";
        rec.label = "녹취 DB (채널 · 내선 연동)";
        rec.status = "PLANNED";
        rec.detail = "녹취 DB 접속 연동 후 미사용 녹취 채널/내선 비교 예정 (계정별 설정 틀 준비됨)";
        rec.configurable = true;
        resp.connectors.add(rec);

        ExternalResourceConnectorDto ap = new ExternalResourceConnectorDto();
        ap.id = "ap-db";
        ap.label = "AP DB (업무 AP · 내선/Login 매핑)";
        ap.status = "PLANNED";
        ap.detail = "AP DB 접속 연동 후 미할당 AP 계정/내선 교차 검증 예정 (계정별 설정 틀 준비됨)";
        ap.configurable = true;
        resp.connectors.add(ap);

        return resp;
    }
}
