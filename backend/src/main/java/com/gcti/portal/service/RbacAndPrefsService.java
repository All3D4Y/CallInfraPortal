package com.gcti.portal.service;

import com.fasterxml.jackson.core.type.TypeReference;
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
            new RbacPermissionRowDto("dashboard", "대시보드 (역할별 위젯)", "홈", true, true, true),
            new RbacPermissionRowDto("ccp", "실시간 CCP · 미니 위젯", "홈", true, true, true),
            new RbacPermissionRowDto("provision.read", "내선 · CTI 조회 / OXE 스크립트 생성", "프로비저닝", true, true, false),
            new RbacPermissionRowDto("provision.write", "내선 · CTI Config 생성 / 삭제 실행", "프로비저닝", true, true, false),
            new RbacPermissionRowDto("person.manage", "Person 등록 / 수정 / 삭제", "프로비저닝", true, true, false),
            new RbacPermissionRowDto("agentgroup.manage", "Agent Group 상담사 배정 (Shortcut)", "프로비저닝", true, true, false),
            new RbacPermissionRowDto("dialplan.read", "선번장 조회 / Excel 내보내기", "센터 관리", true, true, true),
            new RbacPermissionRowDto("dialplan.write", "선번장 편집 / 가져오기 / 백업 복원", "센터 관리", true, true, false),
            new RbacPermissionRowDto("lookup", "통합 조회 · 센터 정합성 감사", "점검", true, true, true),
            new RbacPermissionRowDto("snapshots.read", "스냅샷 조회 · Diff 비교", "점검", true, true, false),
            new RbacPermissionRowDto("snapshots.restore", "스냅샷 캡처 · 삭제 · Config 실복원", "점검", true, false, false),
            new RbacPermissionRowDto("audit", "운영 감사 로그 열람", "관리", true, false, false),
            new RbacPermissionRowDto("admin.users", "계정 · 권한 관리 (관리자 전용)", "관리", true, false, false),
            new RbacPermissionRowDto("admin.infra", "인프라 · Config 연결 설정 (관리자 전용)", "관리", true, false, false)
        );
    }

    public List<RbacPermissionRowDto> getMatrix() {
        List<RbacPermissionRowDto> defaults = defaultMatrix();
        List<String> rows = jdbc.query(
                "SELECT setting_value::text FROM portal_settings WHERE setting_key = ?",
                (rs, rn) -> rs.getString(1), RBAC_SETTING_KEY);
        if (rows.isEmpty()) return defaults;

        try {
            List<RbacPermissionRowDto> saved = mapper.readValue(rows.get(0), new TypeReference<List<RbacPermissionRowDto>>() {});
            Map<String, RbacPermissionRowDto> byKey = new LinkedHashMap<>();
            for (RbacPermissionRowDto s : saved) {
                if (s != null && s.key != null) byKey.put(s.key, s);
            }
            List<RbacPermissionRowDto> merged = new ArrayList<>();
            for (RbacPermissionRowDto def : defaults) {
                RbacPermissionRowDto hit = byKey.get(def.key);
                if (hit != null) {
                    def.admin = true;
                    if (!def.key.startsWith("admin.")) {
                        def.operator = hit.operator;
                        def.viewer = hit.viewer;
                    } else {
                        def.operator = false;
                        def.viewer = false;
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
                def.viewer = hit.viewer;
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

    public String currentRole() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null || auth.getPrincipal() == null) return "VIEWER";
        String uname = String.valueOf(auth.getPrincipal());
        if (!uname.isEmpty() && !"anonymousUser".equals(uname)) {
            List<String> roles = jdbc.query(
                    "SELECT role FROM users WHERE username = ?",
                    (rs, rn) -> rs.getString("role"), uname);
            if (!roles.isEmpty() && roles.get(0) != null) {
                return roles.get(0).trim().toUpperCase(Locale.ROOT);
            }
        }
        for (GrantedAuthority ga : auth.getAuthorities()) {
            String a = ga.getAuthority();
            if (a != null && a.startsWith("ROLE_")) return a.substring(5).toUpperCase(Locale.ROOT);
        }
        return "VIEWER";
    }

    public MyPermissionsResponse getMyPermissions() {
        MyPermissionsResponse resp = new MyPermissionsResponse();
        resp.username = auditService.currentUsername();
        resp.role = currentRole();
        for (RbacPermissionRowDto row : getMatrix()) {
            resp.permissions.put(row.key, evalRole(row, resp.role));
        }
        return resp;
    }

    public boolean hasPermission(String permKey) {
        String role = currentRole();
        if ("ADMIN".equals(role)) return true;
        if (permKey != null && permKey.startsWith("admin.")) return false;
        for (RbacPermissionRowDto row : getMatrix()) {
            if (row.key.equals(permKey)) {
                return evalRole(row, role);
            }
        }
        return false;
    }

    public void requirePermission(String permKey) {
        if (!hasPermission(permKey)) {
            throw new AccessDeniedException("해당 기능에 대한 접근 권한이 없습니다. (" + permKey + ")");
        }
    }

    private static boolean evalRole(RbacPermissionRowDto row, String role) {
        if ("ADMIN".equalsIgnoreCase(role)) return true;
        if ("OPERATOR".equalsIgnoreCase(role)) return row.operator;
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
