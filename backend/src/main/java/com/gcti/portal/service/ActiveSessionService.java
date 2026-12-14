package com.gcti.portal.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.gcti.portal.dto.AuthDtos.ActiveSessionDto;
import com.gcti.portal.dto.AuthDtos.ActiveSessionsResponse;
import com.gcti.portal.dto.AuthDtos.ForceLogoutResponse;
import java.sql.Timestamp;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.Date;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TimeZone;
import java.util.concurrent.ConcurrentHashMap;
import javax.servlet.http.HttpServletRequest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

/**
 * Lightweight in-memory live user presence & session revocation registry.
 *
 * Tracks authenticated users across logins, API calls, heartbeats (CCP PiP/Widget/Tab/Portal),
 * and periodic session-policy polls without adding any DB write overhead.
 */
@Service
public class ActiveSessionService {

    private static final long OFFLINE_GRACE_MS = 180_000L;      // 3 min without any request -> offline
    private static final long CCP_MODE_TTL_MS = 150_000L;       // 2.5 min since last CCP heartbeat -> mode expires
    private static final long IDLE_THRESHOLD_MS = 180_000L;     // 3 min without user interaction -> IDLE
    private static final long REVOKE_RETENTION_MS = 26 * 3600_000L;

    private static final Map<String, String> MENU_LABELS;
    static {
        Map<String, String> m = new HashMap<>();
        m.put("dashboard", "대시보드");
        m.put("ccp", "실시간 모니터링");
        m.put("unified", "통합 생성 · 삭제");
        m.put("provision", "내선 · CTI");
        m.put("person", "상담사 관리/배정");
        m.put("media", "녹취 · STT");
        m.put("dialplan", "선번장");
        m.put("lookup", "통합 조회");
        m.put("snapshots", "스냅샷 · 복구");
        m.put("admin-requests", "임시 권한 요청");
        m.put("audit", "감사 로그");
        m.put("admin-users", "계정 · 소속 관리");
        m.put("admin-infra", "포탈 관리");
        MENU_LABELS = Collections.unmodifiableMap(m);
    }

    private final JdbcTemplate jdbc;
    private final AuditService auditService;
    private final ObjectMapper mapper = new ObjectMapper();

    private final ConcurrentHashMap<String, SessionEntry> sessions = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, Long> revokedBeforeMs = new ConcurrentHashMap<>();

    public ActiveSessionService(JdbcTemplate jdbc, AuditService auditService) {
        this.jdbc = jdbc;
        this.auditService = auditService;
    }

    private static class ModeStamp {
        volatile long updatedAtMs;
        volatile String customerName = "";
        volatile Boolean streamOk;

        ModeStamp(long updatedAtMs, String customerName, Boolean streamOk) {
            this.updatedAtMs = updatedAtMs;
            this.customerName = customerName != null ? customerName : "";
            this.streamOk = streamOk;
        }
    }

    private static class SessionEntry {
        volatile String username;
        volatile String clientIp = "";
        volatile String clientEnv = "";
        volatile long loginAtMs;
        volatile long lastPollAtMs;
        volatile long lastInteractionAtMs;
        volatile long tokenExpiresAtMs;
        volatile String lastMenuKey = "";
        volatile String lastCcpCustomer = "";
        final ConcurrentHashMap<String, ModeStamp> activeModes = new ConcurrentHashMap<>();

        SessionEntry(String username, long nowMs) {
            this.username = username;
            this.loginAtMs = nowMs;
            this.lastPollAtMs = nowMs;
            this.lastInteractionAtMs = nowMs;
        }
    }

    private static class UserMetaRow {
        String username;
        String displayName;
        String role;
        boolean isActive;
        boolean deleted;
        Timestamp lastLoginAt;
        List<String> assignedCenters = new ArrayList<>();
    }

    public void recordLogin(String username, String clientIp, String userAgent, long tokenExpiresAtMs) {
        if (isBlank(username) || "system".equalsIgnoreCase(username)) return;
        String key = username.trim().toLowerCase(Locale.ROOT);
        long now = System.currentTimeMillis();
        SessionEntry entry = new SessionEntry(username.trim(), now);
        entry.clientIp = safeTrim(clientIp);
        entry.clientEnv = parseClientEnv(userAgent);
        entry.tokenExpiresAtMs = tokenExpiresAtMs;
        sessions.put(key, entry);
    }

    public void recordLogout(String username) {
        if (isBlank(username)) return;
        sessions.remove(username.trim().toLowerCase(Locale.ROOT));
    }

    public void touchAuthenticatedRequest(
            String username,
            String clientIp,
            String userAgent,
            long tokenExpiresAtMs,
            String requestUri) {
        if (isBlank(username) || "system".equalsIgnoreCase(username)) return;
        String uri = requestUri != null ? requestUri : "";
        if ("/api/auth/logout".equals(uri)) {
            return;
        }

        String key = username.trim().toLowerCase(Locale.ROOT);
        long now = System.currentTimeMillis();
        SessionEntry entry = sessions.computeIfAbsent(key, k -> new SessionEntry(username.trim(), now));
        entry.username = username.trim();
        entry.lastPollAtMs = now;
        if (!isBlank(clientIp)) {
            entry.clientIp = clientIp.trim();
        }
        String parsedEnv = parseClientEnv(userAgent);
        if (!parsedEnv.isEmpty()) {
            entry.clientEnv = parsedEnv;
        }
        if (tokenExpiresAtMs > 0) {
            entry.tokenExpiresAtMs = tokenExpiresAtMs;
        }

        // Distinguish background polls from genuine user interactions
        if (isPassivePollUri(uri)) {
            return;
        }
        // Usage telemetry endpoints update interaction/mode explicitly in their own hooks
        if ("/api/usage/heartbeat".equals(uri) || "/api/usage/event".equals(uri)) {
            return;
        }

        entry.lastInteractionAtMs = now;
        if (uri.startsWith("/api/ccp/stream")) {
            entry.activeModes.putIfAbsent("CCP_TAB", new ModeStamp(now, entry.lastCcpCustomer, Boolean.TRUE));
        }
    }

    public void recordHeartbeat(
            String username,
            String mode,
            String customerName,
            Boolean streamOk,
            String clientIp,
            String userAgent) {
        if (isBlank(username) || "system".equalsIgnoreCase(username)) return;
        String normMode = mode != null ? mode.trim().toUpperCase(Locale.ROOT) : "";
        if (normMode.isEmpty()) return;

        String key = username.trim().toLowerCase(Locale.ROOT);
        long now = System.currentTimeMillis();
        SessionEntry entry = sessions.computeIfAbsent(key, k -> new SessionEntry(username.trim(), now));
        entry.username = username.trim();
        entry.lastPollAtMs = now;
        entry.lastInteractionAtMs = now;
        if (!isBlank(clientIp)) entry.clientIp = clientIp.trim();
        String parsedEnv = parseClientEnv(userAgent);
        if (!parsedEnv.isEmpty()) entry.clientEnv = parsedEnv;

        String cust = safeTrim(customerName);
        if (!cust.isEmpty() && normMode.startsWith("CCP_")) {
            entry.lastCcpCustomer = cust;
        }
        entry.activeModes.put(normMode, new ModeStamp(now, cust, streamOk));
    }

    public void recordMenuOrFeature(
            String username,
            String category,
            String eventType,
            String targetKey,
            String customerName) {
        if (isBlank(username) || "system".equalsIgnoreCase(username)) return;
        String key = username.trim().toLowerCase(Locale.ROOT);
        long now = System.currentTimeMillis();
        SessionEntry entry = sessions.computeIfAbsent(key, k -> new SessionEntry(username.trim(), now));
        entry.username = username.trim();
        entry.lastPollAtMs = now;
        entry.lastInteractionAtMs = now;

        String cat = category != null ? category.trim().toUpperCase(Locale.ROOT) : "";
        String evt = eventType != null ? eventType.trim().toUpperCase(Locale.ROOT) : "";
        String target = safeTrim(targetKey);
        String cust = safeTrim(customerName);

        if ("MENU".equals(cat) && "MENU_VISIT".equals(evt) && !target.isEmpty()) {
            entry.lastMenuKey = target;
            if (!"ccp".equals(target)) {
                entry.activeModes.remove("CCP_TAB");
            }
        }
        if ("CCP".equals(cat)) {
            if (!cust.isEmpty()) entry.lastCcpCustomer = cust;
            if ("CCP_LAUNCH_PIP".equals(evt)) {
                entry.activeModes.put("CCP_PIP", new ModeStamp(now, cust, Boolean.TRUE));
            } else if ("CCP_LAUNCH_WIDGET".equals(evt)) {
                entry.activeModes.put("CCP_WIDGET", new ModeStamp(now, cust, Boolean.TRUE));
            } else if ("CCP_OPEN_DETAIL".equals(evt)) {
                entry.activeModes.put("CCP_TAB", new ModeStamp(now, cust, Boolean.TRUE));
            }
        }
    }

    public boolean isTokenRevoked(String username, long tokenIssuedAtMs) {
        if (isBlank(username)) return false;
        Long revokedAt = revokedBeforeMs.get(username.trim().toLowerCase(Locale.ROOT));
        return revokedAt != null && tokenIssuedAtMs < revokedAt;
    }

    public ForceLogoutResponse forceLogout(String targetUsername, String actorUsername) {
        if (isBlank(targetUsername)) {
            throw new IllegalArgumentException("대상 사용자 아이디를 입력하세요.");
        }
        String target = targetUsername.trim();
        String actor = actorUsername != null ? actorUsername.trim() : "admin";
        if (target.equalsIgnoreCase(actor)) {
            throw new IllegalArgumentException("현재 로그인된 본인 계정은 강제 로그아웃할 수 없습니다.");
        }

        String key = target.toLowerCase(Locale.ROOT);
        revokedBeforeMs.put(key, System.currentTimeMillis());
        sessions.remove(key);

        auditService.recordSimple(
                "LOGOUT",
                "Portal",
                "User",
                target,
                "",
                "",
                "관리자 강제 로그아웃 (실행: " + actor + ")");

        ForceLogoutResponse resp = new ForceLogoutResponse();
        resp.ok = true;
        resp.username = target;
        resp.message = target + " 계정의 세션을 강제 종료했습니다.";
        return resp;
    }

    public ActiveSessionsResponse getActiveSessions(String requestingUsername) {
        long now = System.currentTimeMillis();
        pruneExpired(now);

        List<SessionEntry> snapshot = new ArrayList<>(sessions.values());
        Map<String, UserMetaRow> userMetaMap = loadUserMeta(snapshot);

        ActiveSessionsResponse resp = new ActiveSessionsResponse();
        resp.generatedAt = formatKst(now);

        List<ActiveSessionDto> rows = new ArrayList<>();
        for (SessionEntry e : snapshot) {
            if (isExpired(e, now)) continue;
            String key = e.username.toLowerCase(Locale.ROOT);
            UserMetaRow meta = userMetaMap.get(key);
            if (meta != null && (!meta.isActive || meta.deleted)) {
                sessions.remove(key);
                continue;
            }

            ActiveSessionDto dto = new ActiveSessionDto();
            dto.username = meta != null ? meta.username : e.username;
            dto.displayName = meta != null && !isBlank(meta.displayName) ? meta.displayName : dto.username;
            dto.role = meta != null && !isBlank(meta.role) ? meta.role : "OPERATOR";
            dto.assignedCenters = meta != null ? new ArrayList<>(meta.assignedCenters) : new ArrayList<>();
            dto.clientIp = e.clientIp;
            dto.clientEnv = e.clientEnv;
            dto.currentUser = requestingUsername != null && dto.username.equalsIgnoreCase(requestingUsername.trim());

            // Collect fresh modes
            ModeStamp pip = freshMode(e.activeModes.get("CCP_PIP"), now, CCP_MODE_TTL_MS);
            ModeStamp widget = freshMode(e.activeModes.get("CCP_WIDGET"), now, CCP_MODE_TTL_MS);
            ModeStamp tab = freshMode(e.activeModes.get("CCP_TAB"), now, CCP_MODE_TTL_MS);
            ModeStamp portalAct = freshMode(e.activeModes.get("PORTAL_ACTIVE"), now, CCP_MODE_TTL_MS);

            Set<String> modesList = new LinkedHashSet<>();
            if (pip != null) modesList.add("CCP_PIP");
            if (widget != null) modesList.add("CCP_WIDGET");
            if (tab != null) modesList.add("CCP_TAB");
            if (portalAct != null) modesList.add("PORTAL_ACTIVE");
            dto.activeModes = new ArrayList<>(modesList);

            ModeStamp primaryCcp = pip != null ? pip : (widget != null ? widget : tab);
            String primaryCcpMode = pip != null ? "CCP_PIP" : (widget != null ? "CCP_WIDGET" : (tab != null ? "CCP_TAB" : null));

            long lastSeenSec = Math.max(0L, (now - e.lastPollAtMs) / 1000L);
            long idleSec = Math.max(0L, (now - e.lastInteractionAtMs) / 1000L);
            dto.lastSeenSecondsAgo = lastSeenSec;

            if (primaryCcp != null && primaryCcpMode != null) {
                dto.status = "CCP";
                dto.mode = primaryCcpMode;
                dto.modeLabel = "CCP_PIP".equals(primaryCcpMode)
                        ? "CCP PiP"
                        : ("CCP_WIDGET".equals(primaryCcpMode) ? "CCP 위젯" : "CCP 웹");
                String cust = !isBlank(primaryCcp.customerName)
                        ? primaryCcp.customerName
                        : (!isBlank(e.lastCcpCustomer)
                                ? e.lastCcpCustomer
                                : (dto.assignedCenters.size() == 1 ? dto.assignedCenters.get(0) : ""));
                dto.currentTarget = cust;
                dto.streamOk = primaryCcp.streamOk;
                dto.idleSeconds = 0L;
                resp.ccpCount++;
            } else if (now - e.lastInteractionAtMs <= IDLE_THRESHOLD_MS) {
                dto.status = "ACTIVE";
                dto.mode = portalAct != null ? "PORTAL_ACTIVE" : "PORTAL";
                dto.modeLabel = "포탈 활성";
                dto.currentTarget = resolveMenuLabel(e.lastMenuKey);
                dto.idleSeconds = idleSec;
                resp.activeCount++;
            } else {
                dto.status = "IDLE";
                dto.mode = "PORTAL";
                dto.modeLabel = "유휴";
                dto.currentTarget = resolveMenuLabel(e.lastMenuKey);
                dto.idleSeconds = idleSec;
                resp.idleCount++;
            }

            long effectiveLoginMs = e.loginAtMs;
            if (meta != null && meta.lastLoginAt != null && meta.lastLoginAt.getTime() < effectiveLoginMs) {
                // If backend restarted after user logged in, show actual last_login_at when within 24h
                long diff = now - meta.lastLoginAt.getTime();
                if (diff >= 0 && diff <= 24 * 3600_000L) {
                    effectiveLoginMs = meta.lastLoginAt.getTime();
                }
            }
            dto.loginAt = formatKst(effectiveLoginMs);
            dto.lastActiveAt = formatKst(Math.max(e.lastInteractionAtMs, primaryCcp != null ? primaryCcp.updatedAtMs : 0L));
            dto.sessionDurationMinutes = Math.max(0L, (now - effectiveLoginMs) / 60_000L);

            rows.add(dto);
        }

        // Sort: CCP live first, then ACTIVE, then IDLE; within group most recently active first
        rows.sort(Comparator
                .comparingInt((ActiveSessionDto d) -> statusRank(d.status))
                .thenComparingLong((ActiveSessionDto d) -> d.idleSeconds)
                .thenComparing(d -> d.username.toLowerCase(Locale.ROOT)));

        resp.sessions = rows;
        resp.totalCount = rows.size();
        return resp;
    }

    @Scheduled(fixedDelay = 120_000)
    public void scheduledCleanup() {
        long now = System.currentTimeMillis();
        pruneExpired(now);
        revokedBeforeMs.entrySet().removeIf(e -> now - e.getValue() > REVOKE_RETENTION_MS);
    }

    private void pruneExpired(long now) {
        sessions.entrySet().removeIf(e -> isExpired(e.getValue(), now));
    }

    private static boolean isExpired(SessionEntry e, long now) {
        if (e == null) return true;
        if (now - e.lastPollAtMs > OFFLINE_GRACE_MS) return true;
        if (e.tokenExpiresAtMs > 0 && now > e.tokenExpiresAtMs + 10_000L) return true;
        return false;
    }

    private static ModeStamp freshMode(ModeStamp stamp, long now, long ttlMs) {
        if (stamp == null) return null;
        return (now - stamp.updatedAtMs <= ttlMs) ? stamp : null;
    }

    private static int statusRank(String status) {
        if ("CCP".equals(status)) return 0;
        if ("ACTIVE".equals(status)) return 1;
        return 2;
    }

    private static boolean isPassivePollUri(String uri) {
        return "/api/auth/session-policy".equals(uri)
                || "/api/temp-permissions/pending-count".equals(uri)
                || "/api/admin/sessions".equals(uri)
                || "/api/health".equals(uri);
    }

    private static String resolveMenuLabel(String menuKey) {
        if (isBlank(menuKey)) return "";
        String mapped = MENU_LABELS.get(menuKey.trim());
        return mapped != null ? mapped : menuKey.trim();
    }

    private Map<String, UserMetaRow> loadUserMeta(List<SessionEntry> entries) {
        Map<String, UserMetaRow> out = new LinkedHashMap<>();
        if (entries == null || entries.isEmpty()) return out;
        List<String> lowerNames = new ArrayList<>();
        StringBuilder placeholders = new StringBuilder();
        for (SessionEntry e : entries) {
            if (isBlank(e.username)) continue;
            if (placeholders.length() > 0) placeholders.append(',');
            placeholders.append('?');
            lowerNames.add(e.username.toLowerCase(Locale.ROOT));
        }
        if (lowerNames.isEmpty()) return out;

        String sql = "SELECT username, display_name, role, is_active, deleted_at, last_login_at, assigned_customers::text "
                + "FROM users WHERE LOWER(username) IN (" + placeholders + ")";
        List<UserMetaRow> rows = jdbc.query(sql, (rs, rowNum) -> {
            UserMetaRow m = new UserMetaRow();
            m.username = rs.getString("username");
            m.displayName = rs.getString("display_name");
            m.role = rs.getString("role");
            m.isActive = rs.getBoolean("is_active");
            m.deleted = rs.getTimestamp("deleted_at") != null;
            m.lastLoginAt = rs.getTimestamp("last_login_at");
            m.assignedCenters = parseCentersJson(rs.getString("assigned_customers"));
            return m;
        }, lowerNames.toArray());

        for (UserMetaRow m : rows) {
            if (m.username != null) {
                out.put(m.username.toLowerCase(Locale.ROOT), m);
            }
        }
        return out;
    }

    private List<String> parseCentersJson(String raw) {
        if (isBlank(raw)) return Collections.emptyList();
        try {
            List<String> parsed = mapper.readValue(raw, new TypeReference<List<String>>() {});
            if (parsed == null) return Collections.emptyList();
            List<String> clean = new ArrayList<>();
            for (String s : parsed) {
                if (s != null && !s.trim().isEmpty()) clean.add(s.trim());
            }
            return clean;
        } catch (Exception ignored) {
            return Collections.emptyList();
        }
    }

    public static String resolveClientIp(HttpServletRequest request) {
        if (request == null) return "";
        String xReal = request.getHeader("X-Real-IP");
        if (xReal != null && !xReal.trim().isEmpty()) {
            return xReal.trim();
        }
        String xff = request.getHeader("X-Forwarded-For");
        if (xff != null && !xff.trim().isEmpty()) {
            return xff.split(",", 2)[0].trim();
        }
        return request.getRemoteAddr() != null ? request.getRemoteAddr().trim() : "";
    }

    public static String parseClientEnv(String ua) {
        if (ua == null || ua.trim().isEmpty()) return "";
        String u = ua;
        String browser;
        if (u.contains("Edg/")) browser = "Edge";
        else if (u.contains("Whale/")) browser = "Whale";
        else if (u.contains("OPR/") || u.contains("Opera")) browser = "Opera";
        else if (u.contains("Chrome/") && !u.contains("Chromium")) browser = "Chrome";
        else if (u.contains("Firefox/")) browser = "Firefox";
        else if (u.contains("Safari/") && !u.contains("Chrome/")) browser = "Safari";
        else browser = "Browser";

        String os;
        if (u.contains("Windows")) os = "Windows";
        else if (u.contains("Mac OS X") || u.contains("Macintosh")) os = "macOS";
        else if (u.contains("Android")) os = "Android";
        else if (u.contains("iPhone") || u.contains("iPad")) os = "iOS";
        else if (u.contains("Linux")) os = "Linux";
        else os = "";

        return os.isEmpty() ? browser : (browser + " · " + os);
    }

    private static String formatKst(long epochMs) {
        if (epochMs <= 0) return "";
        SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd HH:mm:ss");
        sdf.setTimeZone(TimeZone.getTimeZone("Asia/Seoul"));
        return sdf.format(new Date(epochMs));
    }

    private static boolean isBlank(String s) {
        return s == null || s.trim().isEmpty();
    }

    private static String safeTrim(String s) {
        return s == null ? "" : s.trim();
    }
}
