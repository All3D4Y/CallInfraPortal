package com.gcti.portal.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.gcti.portal.config.PortalProperties;
import com.gcti.portal.dto.AuthDtos.SessionPolicyDto;
import com.gcti.portal.dto.AuthDtos.SessionPolicyUpdateRequest;
import java.sql.Timestamp;
import java.text.SimpleDateFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class SessionSecurityService {

    public static final String SETTING_KEY = "security.session";
    public static final int DEFAULT_IDLE_TIMEOUT_MINUTES = 60;
    public static final int MIN_IDLE_TIMEOUT_MINUTES = 5;
    public static final int MAX_IDLE_TIMEOUT_MINUTES = 1440;
    public static final int DEFAULT_WARNING_SECONDS = 60;
    public static final int MIN_WARNING_SECONDS = 15;
    public static final int MAX_WARNING_SECONDS = 300;
    private static final long SERVER_TOKEN_GRACE_MS = 2 * 60_000L;

    private final JdbcTemplate jdbc;
    private final PortalProperties portalProps;
    private final AuditService auditService;
    private final ObjectMapper mapper = new ObjectMapper();

    private volatile SessionPolicyDto cachedPolicy;

    public SessionSecurityService(
            JdbcTemplate jdbc,
            PortalProperties portalProps,
            AuditService auditService) {
        this.jdbc = jdbc;
        this.portalProps = portalProps;
        this.auditService = auditService;
    }

    public SessionPolicyDto getPolicy() {
        SessionPolicyDto hit = cachedPolicy;
        if (hit != null) {
            return copyOf(hit);
        }
        SessionPolicyDto loaded = loadFromDb();
        cachedPolicy = loaded;
        return copyOf(loaded);
    }

    public long effectiveAccessTokenTtlMs() {
        SessionPolicyDto policy = getPolicy();
        if (policy.autoLogoutEnabled) {
            return (policy.idleTimeoutMinutes * 60_000L) + SERVER_TOKEN_GRACE_MS;
        }
        return Math.max(1, portalProps.getJwtExpirationHours()) * 3600_000L;
    }

    @Transactional
    public SessionPolicyDto updatePolicy(SessionPolicyUpdateRequest req) {
        SessionPolicyDto current = loadFromDb();
        boolean enabled = req != null && req.autoLogoutEnabled != null
                ? req.autoLogoutEnabled
                : current.autoLogoutEnabled;
        int idleMinutes = req != null && req.idleTimeoutMinutes != null
                ? req.idleTimeoutMinutes
                : current.idleTimeoutMinutes;
        int warningSeconds = req != null && req.warningSeconds != null
                ? req.warningSeconds
                : current.warningSeconds;

        if (idleMinutes < MIN_IDLE_TIMEOUT_MINUTES || idleMinutes > MAX_IDLE_TIMEOUT_MINUTES) {
            throw new IllegalArgumentException(
                    "자동 로그아웃 시간은 " + MIN_IDLE_TIMEOUT_MINUTES + "분에서 " + MAX_IDLE_TIMEOUT_MINUTES + "분 사이로 설정하세요.");
        }
        if (warningSeconds < MIN_WARNING_SECONDS || warningSeconds > MAX_WARNING_SECONDS) {
            throw new IllegalArgumentException(
                    "만료 전 알림 시간은 " + MIN_WARNING_SECONDS + "초에서 " + MAX_WARNING_SECONDS + "초 사이로 설정하세요.");
        }
        int maxAllowedWarning = Math.max(MIN_WARNING_SECONDS, (idleMinutes * 60) - 30);
        if (warningSeconds > maxAllowedWarning) {
            warningSeconds = maxAllowedWarning;
        }

        String actor = auditService.currentUsername();
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("autoLogoutEnabled", enabled);
        payload.put("idleTimeoutMinutes", idleMinutes);
        payload.put("warningSeconds", warningSeconds);
        payload.put("ccpExempt", Boolean.TRUE);

        try {
            String json = mapper.writeValueAsString(payload);
            jdbc.update(
                    "INSERT INTO portal_settings (setting_key, setting_value, updated_by, updated_at) "
                    + "VALUES (?, ?::jsonb, ?, NOW()) "
                    + "ON CONFLICT (setting_key) DO UPDATE SET "
                    + "setting_value = EXCLUDED.setting_value, updated_by = EXCLUDED.updated_by, updated_at = NOW()",
                    SETTING_KEY, json, actor != null ? actor : "");
        } catch (Exception ex) {
            throw new IllegalStateException("세션 정책 저장 실패: " + ex.getMessage(), ex);
        }

        SessionPolicyDto updated = loadFromDb();
        cachedPolicy = updated;

        String detail = enabled
                ? ("자동 로그아웃 정책 변경: 사용 · " + idleMinutes + "분 (사전 알림 " + warningSeconds + "초, CCP 상시 예외)")
                : "자동 로그아웃 정책 변경: 사용 안 함";
        auditService.recordSimple("UPDATE", "Portal", "SessionPolicy", SETTING_KEY, "", "", detail);

        return copyOf(updated);
    }

    private SessionPolicyDto loadFromDb() {
        SessionPolicyDto dto = defaultPolicy();
        try {
            List<Map<String, Object>> rows = jdbc.queryForList(
                    "SELECT setting_value::text AS val, updated_by, updated_at FROM portal_settings WHERE setting_key = ?",
                    SETTING_KEY);
            if (!rows.isEmpty()) {
                Map<String, Object> row = rows.get(0);
                String raw = row.get("val") != null ? String.valueOf(row.get("val")) : "";
                if (!raw.trim().isEmpty()) {
                    Map<String, Object> map = mapper.readValue(raw, new TypeReference<LinkedHashMap<String, Object>>() {});
                    if (map.get("autoLogoutEnabled") instanceof Boolean) {
                        dto.autoLogoutEnabled = (Boolean) map.get("autoLogoutEnabled");
                    }
                    int parsedMin = parseInt(map.get("idleTimeoutMinutes"), DEFAULT_IDLE_TIMEOUT_MINUTES);
                    dto.idleTimeoutMinutes = clamp(parsedMin, MIN_IDLE_TIMEOUT_MINUTES, MAX_IDLE_TIMEOUT_MINUTES);
                    int parsedWarn = parseInt(map.get("warningSeconds"), DEFAULT_WARNING_SECONDS);
                    int maxWarn = Math.max(MIN_WARNING_SECONDS, (dto.idleTimeoutMinutes * 60) - 30);
                    dto.warningSeconds = clamp(parsedWarn, MIN_WARNING_SECONDS, Math.min(MAX_WARNING_SECONDS, maxWarn));
                }
                dto.ccpExempt = true;
                dto.updatedBy = row.get("updated_by") != null ? String.valueOf(row.get("updated_by")) : "";
                Object ts = row.get("updated_at");
                if (ts instanceof Timestamp) {
                    dto.updatedAt = new SimpleDateFormat("yyyy-MM-dd HH:mm:ss").format((Timestamp) ts);
                } else if (ts != null) {
                    dto.updatedAt = String.valueOf(ts);
                }
            }
        } catch (Exception ignored) {
        }
        return dto;
    }

    private static SessionPolicyDto defaultPolicy() {
        SessionPolicyDto dto = new SessionPolicyDto();
        dto.autoLogoutEnabled = true;
        dto.idleTimeoutMinutes = DEFAULT_IDLE_TIMEOUT_MINUTES;
        dto.warningSeconds = DEFAULT_WARNING_SECONDS;
        dto.ccpExempt = true;
        dto.updatedBy = "";
        dto.updatedAt = "";
        return dto;
    }

    private static SessionPolicyDto copyOf(SessionPolicyDto src) {
        SessionPolicyDto dst = new SessionPolicyDto();
        dst.autoLogoutEnabled = src.autoLogoutEnabled;
        dst.idleTimeoutMinutes = src.idleTimeoutMinutes;
        dst.warningSeconds = src.warningSeconds;
        dst.ccpExempt = true;
        dst.updatedBy = src.updatedBy;
        dst.updatedAt = src.updatedAt;
        return dst;
    }

    private static int parseInt(Object raw, int fallback) {
        if (raw == null) return fallback;
        if (raw instanceof Number) return ((Number) raw).intValue();
        try {
            return Integer.parseInt(String.valueOf(raw).trim());
        } catch (Exception ex) {
            return fallback;
        }
    }

    private static int clamp(int val, int min, int max) {
        return Math.max(min, Math.min(max, val));
    }
}
