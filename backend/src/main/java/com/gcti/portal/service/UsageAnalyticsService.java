package com.gcti.portal.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.gcti.portal.dto.UsageDtos.CenterBreakdownRow;
import com.gcti.portal.dto.UsageDtos.DailyTrendRow;
import com.gcti.portal.dto.UsageDtos.FeatureBreakdownRow;
import com.gcti.portal.dto.UsageDtos.FeatureEventRequest;
import com.gcti.portal.dto.UsageDtos.HeartbeatRequest;
import com.gcti.portal.dto.UsageDtos.HourlyActivityRow;
import com.gcti.portal.dto.UsageDtos.ModeBreakdownRow;
import com.gcti.portal.dto.UsageDtos.UsageKpiDto;
import com.gcti.portal.dto.UsageDtos.UsageSummaryResponse;
import com.gcti.portal.dto.UsageDtos.UserBreakdownRow;
import java.sql.Date;
import java.sql.Timestamp;
import java.text.SimpleDateFormat;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TimeZone;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

@Service
public class UsageAnalyticsService {

    private static final ZoneId KST = ZoneId.of("Asia/Seoul");
    private static final DateTimeFormatter DATE_FMT = DateTimeFormatter.ISO_LOCAL_DATE;
    private static final Set<String> VALID_MODES = Collections.unmodifiableSet(
            new HashSet<>(Arrays.asList("CCP_TAB", "CCP_PIP", "CCP_WIDGET", "PORTAL_ACTIVE")));
    private static final Set<String> CCP_MODES = Collections.unmodifiableSet(
            new HashSet<>(Arrays.asList("CCP_TAB", "CCP_PIP", "CCP_WIDGET")));
    private static final Set<String> VALID_CATEGORIES = Collections.unmodifiableSet(
            new HashSet<>(Arrays.asList("CCP", "MENU", "SELF_SERVICE", "STREAM")));
    private static final long HEARTBEAT_MIN_GAP_MS = 40_000L;

    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper = new ObjectMapper();
    private final ConcurrentHashMap<String, Long> lastHeartbeatMs = new ConcurrentHashMap<>();

    public UsageAnalyticsService(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    private static class UserMeta {
        String username;
        String displayName;
        String role;
        boolean isActive;
        boolean deleted;
        List<String> assignedCustomers = new ArrayList<>();
    }

    public boolean recordHeartbeat(String username, HeartbeatRequest req) {
        if (req == null || isBlank(username) || "system".equalsIgnoreCase(username)) {
            return false;
        }
        String mode = normalizeUpper(req.mode);
        if (!VALID_MODES.contains(mode)) {
            return false;
        }

        // Anti-inflation guard: prevent duplicate multi-tab heartbeats for the same user+mode within 40s
        String dedupeKey = username.toLowerCase(Locale.ROOT) + "|" + mode;
        long nowMs = System.currentTimeMillis();
        Long prevMs = lastHeartbeatMs.get(dedupeKey);
        if (prevMs != null && nowMs - prevMs < HEARTBEAT_MIN_GAP_MS) {
            return false;
        }
        lastHeartbeatMs.put(dedupeKey, nowMs);

        int delta = req.deltaSeconds != null ? req.deltaSeconds : 60;
        delta = Math.max(5, Math.min(120, delta));

        UserMeta u = loadSingleUserMeta(username);
        String resolvedCustomer = trimMax(req.customerName, 160);
        if (resolvedCustomer.isEmpty() && u.assignedCustomers.size() == 1) {
            resolvedCustomer = trimMax(u.assignedCustomers.get(0), 160);
        }

        int okInc = 0;
        int errInc = 0;
        if (CCP_MODES.contains(mode) && req.streamOk != null) {
            if (Boolean.TRUE.equals(req.streamOk)) okInc = 1;
            else errInc = 1;
        }

        ZonedDateTime kstNow = ZonedDateTime.now(KST);
        Date usageDate = Date.valueOf(kstNow.toLocalDate());
        int hourBit = 1 << kstNow.getHour();

        jdbc.update(
                "INSERT INTO usage_daily_summary "
                + "(usage_date, username, display_name, user_role, mode, customer_name, "
                + " active_seconds, heartbeat_count, stream_ok_count, stream_err_count, hour_mask, first_seen_at, last_seen_at) "
                + "VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, NOW(), NOW()) "
                + "ON CONFLICT (usage_date, username, mode, customer_name) DO UPDATE SET "
                + " display_name = EXCLUDED.display_name, "
                + " user_role = EXCLUDED.user_role, "
                + " active_seconds = usage_daily_summary.active_seconds + EXCLUDED.active_seconds, "
                + " heartbeat_count = usage_daily_summary.heartbeat_count + 1, "
                + " stream_ok_count = usage_daily_summary.stream_ok_count + EXCLUDED.stream_ok_count, "
                + " stream_err_count = usage_daily_summary.stream_err_count + EXCLUDED.stream_err_count, "
                + " hour_mask = usage_daily_summary.hour_mask | EXCLUDED.hour_mask, "
                + " last_seen_at = NOW()",
                usageDate,
                u.username,
                trimMax(u.displayName, 100),
                trimMax(u.role, 32),
                mode,
                resolvedCustomer,
                delta,
                okInc,
                errInc,
                hourBit
        );
        return true;
    }

    public boolean recordEvent(String username, FeatureEventRequest req) {
        if (req == null || isBlank(username) || "system".equalsIgnoreCase(username)) {
            return false;
        }
        String category = normalizeUpper(req.category);
        if (!VALID_CATEGORIES.contains(category)) {
            category = "CCP";
        }
        String eventType = trimMax(normalizeUpper(req.eventType), 64);
        if (eventType.isEmpty()) {
            return false;
        }
        String targetKey = trimMax(req.targetKey, 120);
        int inc = req.count != null ? Math.max(1, Math.min(50, req.count)) : 1;

        UserMeta u = loadSingleUserMeta(username);
        String resolvedCustomer = trimMax(req.customerName, 160);
        if (resolvedCustomer.isEmpty() && u.assignedCustomers.size() == 1) {
            resolvedCustomer = trimMax(u.assignedCustomers.get(0), 160);
        }

        Date usageDate = Date.valueOf(ZonedDateTime.now(KST).toLocalDate());
        jdbc.update(
                "INSERT INTO usage_feature_events "
                + "(usage_date, username, display_name, user_role, category, event_type, target_key, customer_name, event_count, last_at) "
                + "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW()) "
                + "ON CONFLICT (usage_date, username, category, event_type, target_key, customer_name) DO UPDATE SET "
                + " display_name = EXCLUDED.display_name, "
                + " user_role = EXCLUDED.user_role, "
                + " event_count = usage_feature_events.event_count + EXCLUDED.event_count, "
                + " last_at = NOW()",
                usageDate,
                u.username,
                trimMax(u.displayName, 100),
                trimMax(u.role, 32),
                category,
                eventType,
                targetKey,
                resolvedCustomer,
                inc
        );
        return true;
    }

    public UsageSummaryResponse getSummary(String fromDateStr, String toDateStr, String roleScopeRaw, String customerFilterRaw) {
        LocalDate today = ZonedDateTime.now(KST).toLocalDate();
        LocalDate toDate = parseLocalDate(toDateStr, today);
        LocalDate fromDate = parseLocalDate(fromDateStr, toDate.minusDays(29));
        if (fromDate.isAfter(toDate)) {
            LocalDate tmp = fromDate;
            fromDate = toDate;
            toDate = tmp;
        }
        long span = ChronoUnit.DAYS.between(fromDate, toDate) + 1;
        if (span > 366) {
            fromDate = toDate.minusDays(365);
            span = 366;
        }

        String roleScope = normalizeRoleScope(roleScopeRaw);
        String customerFilter = customerFilterRaw == null ? "" : customerFilterRaw.trim();
        if ("전체".equals(customerFilter) || "ALL".equalsIgnoreCase(customerFilter)) {
            customerFilter = "";
        }

        UsageSummaryResponse resp = new UsageSummaryResponse();
        resp.fromDate = fromDate.format(DATE_FMT);
        resp.toDate = toDate.format(DATE_FMT);
        resp.roleScope = roleScope;
        resp.customerFilter = customerFilter;
        resp.daysInRange = (int) span;
        resp.generatedAt = formatKstNow();

        // 1. Load all users metadata
        Map<String, UserMeta> usersByName = loadAllUsersMeta();
        Set<String> availableCustomers = new LinkedHashSet<>();

        int registeredInScope = 0;
        for (UserMeta u : usersByName.values()) {
            for (String c : u.assignedCustomers) {
                if (!isBlank(c)) availableCustomers.add(c);
            }
            if (!u.deleted && u.isActive && matchesRoleScope(u.role, roleScope)) {
                if (customerFilter.isEmpty() || containsIgnoreCase(u.assignedCustomers, customerFilter)) {
                    registeredInScope++;
                }
            }
        }

        // Pre-seed daily map
        Map<String, DailyTrendRow> dailyMap = new LinkedHashMap<>();
        Map<String, Set<String>> dailyActiveUsers = new HashMap<>();
        Map<String, Set<String>> dailyCcpUsers = new HashMap<>();
        for (int i = 0; i < span; i++) {
            String ds = fromDate.plusDays(i).format(DATE_FMT);
            DailyTrendRow row = new DailyTrendRow();
            row.date = ds;
            dailyMap.put(ds, row);
            dailyActiveUsers.put(ds, new HashSet<String>());
            dailyCcpUsers.put(ds, new HashSet<String>());
        }

        // Tracking accumulators
        Map<String, Set<String>> userActiveDaysMap = new HashMap<>();
        Map<String, Set<String>> userCcpDaysMap = new HashMap<>();
        Set<String> allActiveUsersSet = new HashSet<>();
        Set<String> ccpActiveUsersSet = new HashSet<>();

        // Hourly distinct user-days
        @SuppressWarnings("unchecked")
        Set<String>[] hourUserDays = new Set[24];
        @SuppressWarnings("unchecked")
        Set<String>[] hourCcpUserDays = new Set[24];
        for (int h = 0; h < 24; h++) {
            hourUserDays[h] = new HashSet<>();
            hourCcpUserDays[h] = new HashSet<>();
        }

        // Mode breakdown accumulators
        Map<String, Integer> modeSeconds = new LinkedHashMap<>();
        Map<String, Integer> modeHeartbeats = new LinkedHashMap<>();
        Map<String, Set<String>> modeUsers = new LinkedHashMap<>();
        for (String m : Arrays.asList("CCP_PIP", "CCP_WIDGET", "CCP_TAB", "PORTAL_ACTIVE")) {
            modeSeconds.put(m, 0);
            modeHeartbeats.put(m, 0);
            modeUsers.put(m, new HashSet<String>());
        }

        // Center & User accumulators
        Map<String, CenterAcc> centerMap = new LinkedHashMap<>();
        Map<String, UserAcc> userMap = new LinkedHashMap<>();

        // Pre-seed active registered users in scope so even 0-usage pilot managers are visible in userBreakdown
        for (UserMeta u : usersByName.values()) {
            if (!u.deleted && u.isActive && matchesRoleScope(u.role, roleScope)) {
                if (customerFilter.isEmpty() || containsIgnoreCase(u.assignedCustomers, customerFilter)) {
                    UserAcc ua = getOrCreateUserAcc(userMap, u.username, usersByName, u.displayName, u.role);
                    if (ua.assignedCenters.isEmpty() && !u.assignedCustomers.isEmpty()) {
                        ua.assignedCenters.addAll(u.assignedCustomers);
                    }
                }
            }
        }

        int streamOkTotal = 0;
        int streamErrTotal = 0;

        // 2. Query usage_daily_summary
        List<Map<String, Object>> summaryRows = jdbc.queryForList(
                "SELECT usage_date, username, display_name, user_role, mode, customer_name, "
                + "active_seconds, heartbeat_count, stream_ok_count, stream_err_count, hour_mask, last_seen_at "
                + "FROM usage_daily_summary "
                + "WHERE usage_date >= ? AND usage_date <= ?",
                Date.valueOf(fromDate), Date.valueOf(toDate)
        );

        for (Map<String, Object> r : summaryRows) {
            String uname = str(r.get("username"));
            String storedRole = str(r.get("user_role"));
            String role = resolveEffectiveRole(uname, storedRole, usersByName);
            if (!matchesRoleScope(role, roleScope)) continue;

            String cust = str(r.get("customer_name"));
            if (!cust.isEmpty()) availableCustomers.add(cust);
            if (!customerFilter.isEmpty() && !customerFilter.equalsIgnoreCase(cust)) continue;

            String dateStr = formatSqlDate(r.get("usage_date"));
            String mode = normalizeUpper(str(r.get("mode")));
            int sec = toInt(r.get("active_seconds"));
            int hb = toInt(r.get("heartbeat_count"));
            int ok = toInt(r.get("stream_ok_count"));
            int err = toInt(r.get("stream_err_count"));
            int hourMask = toInt(r.get("hour_mask"));
            String lastAt = formatTs(r.get("last_seen_at"));
            String dispName = str(r.get("display_name"));

            boolean isCcp = CCP_MODES.contains(mode);
            if (isCcp) {
                streamOkTotal += ok;
                streamErrTotal += err;
            }

            allActiveUsersSet.add(uname);
            addToSetMap(userActiveDaysMap, uname, dateStr);
            if (isCcp) {
                ccpActiveUsersSet.add(uname);
                addToSetMap(userCcpDaysMap, uname, dateStr);
            }

            DailyTrendRow drow = dailyMap.get(dateStr);
            if (drow != null) {
                dailyActiveUsers.get(dateStr).add(uname);
                if (isCcp) dailyCcpUsers.get(dateStr).add(uname);
                if ("CCP_TAB".equals(mode)) drow.ccpTabMinutes += sec;       // hold seconds temporarily, convert later
                else if ("CCP_PIP".equals(mode)) drow.ccpPipMinutes += sec;
                else if ("CCP_WIDGET".equals(mode)) drow.ccpWidgetMinutes += sec;
                else if ("PORTAL_ACTIVE".equals(mode)) drow.portalMinutes += sec;
            }

            if (modeSeconds.containsKey(mode)) {
                modeSeconds.put(mode, modeSeconds.get(mode) + sec);
                modeHeartbeats.put(mode, modeHeartbeats.get(mode) + hb);
                modeUsers.get(mode).add(uname);
            }

            String userDayKey = dateStr + "|" + uname;
            for (int h = 0; h < 24; h++) {
                if ((hourMask & (1 << h)) != 0) {
                    hourUserDays[h].add(userDayKey);
                    if (isCcp) hourCcpUserDays[h].add(userDayKey);
                }
            }

            String centerKey = resolveCenterBucket(cust, uname, usersByName);
            CenterAcc ca = getOrCreateCenterAcc(centerMap, centerKey);
            ca.users.add(uname);
            ca.activeDays.add(dateStr);
            if ("CCP_TAB".equals(mode)) ca.ccpTabSec += sec;
            else if ("CCP_PIP".equals(mode)) ca.ccpPipSec += sec;
            else if ("CCP_WIDGET".equals(mode)) ca.ccpWidgetSec += sec;
            else if ("PORTAL_ACTIVE".equals(mode)) ca.portalSec += sec;

            UserAcc ua = getOrCreateUserAcc(userMap, uname, usersByName, dispName, role);
            ua.activeDays.add(dateStr);
            if ("CCP_TAB".equals(mode)) ua.tabSec += sec;
            else if ("CCP_PIP".equals(mode)) ua.pipSec += sec;
            else if ("CCP_WIDGET".equals(mode)) ua.widgetSec += sec;
            else if ("PORTAL_ACTIVE".equals(mode)) ua.portalSec += sec;
            ua.updateLastActive(lastAt);
        }

        // 3. Query usage_feature_events
        Map<String, FeatureAcc> featureMap = new LinkedHashMap<>();
        int totalFeatureEvents = 0;

        List<Map<String, Object>> featRows = jdbc.queryForList(
                "SELECT usage_date, username, display_name, user_role, category, event_type, target_key, customer_name, event_count, last_at "
                + "FROM usage_feature_events "
                + "WHERE usage_date >= ? AND usage_date <= ?",
                Date.valueOf(fromDate), Date.valueOf(toDate)
        );

        for (Map<String, Object> r : featRows) {
            String uname = str(r.get("username"));
            String role = resolveEffectiveRole(uname, str(r.get("user_role")), usersByName);
            if (!matchesRoleScope(role, roleScope)) continue;

            String cust = str(r.get("customer_name"));
            if (!cust.isEmpty()) availableCustomers.add(cust);
            if (!customerFilter.isEmpty() && !customerFilter.equalsIgnoreCase(cust)) continue;

            String dateStr = formatSqlDate(r.get("usage_date"));
            String category = normalizeUpper(str(r.get("category")));
            String eventType = normalizeUpper(str(r.get("event_type")));
            String targetKey = str(r.get("target_key"));
            int cnt = toInt(r.get("event_count"));
            String lastAt = formatTs(r.get("last_at"));

            totalFeatureEvents += cnt;
            allActiveUsersSet.add(uname);
            addToSetMap(userActiveDaysMap, uname, dateStr);

            DailyTrendRow drow = dailyMap.get(dateStr);
            if (drow != null) {
                dailyActiveUsers.get(dateStr).add(uname);
                drow.featureEvents += cnt;
            }

            String fKey = category + "|" + eventType + "|" + targetKey;
            FeatureAcc fa = featureMap.get(fKey);
            if (fa == null) {
                fa = new FeatureAcc(category, eventType, targetKey);
                featureMap.put(fKey, fa);
            }
            fa.count += cnt;
            fa.users.add(uname);

            String centerKey = resolveCenterBucket(cust, uname, usersByName);
            CenterAcc ca = getOrCreateCenterAcc(centerMap, centerKey);
            ca.users.add(uname);
            ca.activeDays.add(dateStr);
            ca.featureEvents += cnt;

            UserAcc ua = getOrCreateUserAcc(userMap, uname, usersByName, str(r.get("display_name")), role);
            ua.activeDays.add(dateStr);
            ua.featureEvents += cnt;
            ua.updateLastActive(lastAt);
        }

        // 4. Query audit_logs for logins & self-service / operational actions in period
        Timestamp fromTs = Timestamp.from(fromDate.atStartOfDay(KST).toInstant());
        Timestamp toTs = Timestamp.from(toDate.plusDays(1).atStartOfDay(KST).toInstant());

        List<Map<String, Object>> auditRows = jdbc.queryForList(
                "SELECT (created_at AT TIME ZONE 'Asia/Seoul')::date AS log_date, "
                + "operator_username, action, target, customer, COUNT(*) AS cnt, MAX(created_at) AS last_at "
                + "FROM audit_logs "
                + "WHERE created_at >= ? AND created_at < ? "
                + "  AND operator_username <> 'system' "
                + "  AND action NOT IN ('LOGIN_FAIL', 'LOGOUT') "
                + "GROUP BY 1, 2, 3, 4, 5",
                fromTs, toTs
        );

        int totalLoginCount = 0;
        int selfServiceActionCount = 0;

        for (Map<String, Object> r : auditRows) {
            String uname = str(r.get("operator_username"));
            UserMeta um = usersByName.get(uname.toLowerCase(Locale.ROOT));
            String role = um != null ? um.role : "UNKNOWN";
            if (!matchesRoleScope(role, roleScope)) continue;

            String rawCust = str(r.get("customer"));
            String resolvedCust = rawCust;
            if (resolvedCust.isEmpty() && um != null && um.assignedCustomers.size() == 1) {
                resolvedCust = um.assignedCustomers.get(0);
            }
            if (!resolvedCust.isEmpty()) availableCustomers.add(resolvedCust);
            if (!customerFilter.isEmpty()) {
                boolean matchDirect = customerFilter.equalsIgnoreCase(resolvedCust);
                boolean matchAssigned = um != null && containsIgnoreCase(um.assignedCustomers, customerFilter);
                if (!matchDirect && !(rawCust.isEmpty() && matchAssigned)) {
                    continue;
                }
            }

            String dateStr = formatSqlDate(r.get("log_date"));
            String action = normalizeUpper(str(r.get("action")));
            String target = str(r.get("target"));
            int cnt = toInt(r.get("cnt"));
            String lastAt = formatTs(r.get("last_at"));

            allActiveUsersSet.add(uname);
            addToSetMap(userActiveDaysMap, uname, dateStr);

            DailyTrendRow drow = dailyMap.get(dateStr);
            if (drow != null) {
                dailyActiveUsers.get(dateStr).add(uname);
                if ("LOGIN".equals(action)) {
                    drow.loginCount += cnt;
                }
            }

            String centerKey = resolveCenterBucket(resolvedCust, uname, usersByName);
            CenterAcc ca = getOrCreateCenterAcc(centerMap, centerKey);
            ca.users.add(uname);
            ca.activeDays.add(dateStr);

            UserAcc ua = getOrCreateUserAcc(userMap, uname, usersByName, um != null ? um.displayName : uname, role);
            ua.activeDays.add(dateStr);
            ua.updateLastActive(lastAt);

            if ("LOGIN".equals(action)) {
                totalLoginCount += cnt;
                ca.loginCount += cnt;
                ua.loginCount += cnt;
            } else if (!("UPDATE".equals(action) && "Portal".equalsIgnoreCase(target))) {
                // Count actual operational/self-service work (Config/AP/Recsee/STT/OXE/DialPlan/TempPerm/Unified)
                selfServiceActionCount += cnt;
            }
        }

        // 5. Query person_edit_requests for manager self-service request turnaround KPI
        List<Map<String, Object>> reqRows = jdbc.queryForList(
                "SELECT requester_user, customer_name, status, created_at, granted_at "
                + "FROM person_edit_requests "
                + "WHERE created_at >= ? AND created_at < ?",
                fromTs, toTs
        );

        int editReqTotal = 0;
        int editReqApproved = 0;
        double leadMinSum = 0.0;
        int leadMinCount = 0;
        for (Map<String, Object> r : reqRows) {
            String uname = str(r.get("requester_user"));
            UserMeta um = usersByName.get(uname.toLowerCase(Locale.ROOT));
            String role = um != null ? um.role : "STAFF";
            if (!matchesRoleScope(role, roleScope)) continue;
            String cust = str(r.get("customer_name"));
            if (!cust.isEmpty()) availableCustomers.add(cust);
            if (!customerFilter.isEmpty() && !customerFilter.equalsIgnoreCase(cust)) continue;

            editReqTotal++;
            String status = normalizeUpper(str(r.get("status")));
            if ("APPROVED".equals(status) || "ACTIVE".equals(status) || "EXPIRED".equals(status) || "REVOKED".equals(status)) {
                editReqApproved++;
                Timestamp cTs = r.get("created_at") instanceof Timestamp ? (Timestamp) r.get("created_at") : null;
                Timestamp gTs = r.get("granted_at") instanceof Timestamp ? (Timestamp) r.get("granted_at") : null;
                if (cTs != null && gTs != null && gTs.getTime() >= cTs.getTime()) {
                    leadMinSum += (gTs.getTime() - cTs.getTime()) / 60000.0;
                    leadMinCount++;
                }
            }
        }
        selfServiceActionCount += editReqTotal;

        // 6. Finalize daily trend (convert seconds to minutes cleanly)
        int activeDaysCount = 0;
        int dauSum = 0;
        String todayStr = today.format(DATE_FMT);
        int todayDau = 0;

        for (DailyTrendRow d : dailyMap.values()) {
            d.activeUsers = dailyActiveUsers.get(d.date).size();
            d.ccpUsers = dailyCcpUsers.get(d.date).size();
            d.ccpTabMinutes = secondsToMinutes(d.ccpTabMinutes);
            d.ccpPipMinutes = secondsToMinutes(d.ccpPipMinutes);
            d.ccpWidgetMinutes = secondsToMinutes(d.ccpWidgetMinutes);
            d.portalMinutes = secondsToMinutes(d.portalMinutes);
            resp.dailyTrend.add(d);

            if (d.activeUsers > 0) {
                activeDaysCount++;
                dauSum += d.activeUsers;
            }
            if (d.date.equals(todayStr)) {
                todayDau = d.activeUsers;
            }
        }

        // 7. Hourly distribution
        for (int h = 0; h < 24; h++) {
            HourlyActivityRow hr = new HourlyActivityRow();
            hr.hour = h;
            hr.userDays = hourUserDays[h].size();
            hr.ccpUserDays = hourCcpUserDays[h].size();
            resp.hourlyDistribution.add(hr);
        }

        // 8. Mode breakdown
        int totalCcpSec = modeSeconds.get("CCP_PIP") + modeSeconds.get("CCP_WIDGET") + modeSeconds.get("CCP_TAB");
        int totalPipWidgetSec = modeSeconds.get("CCP_PIP") + modeSeconds.get("CCP_WIDGET");
        int totalPortalSec = modeSeconds.get("PORTAL_ACTIVE");

        for (String m : Arrays.asList("CCP_PIP", "CCP_WIDGET", "CCP_TAB", "PORTAL_ACTIVE")) {
            int sec = modeSeconds.get(m);
            ModeBreakdownRow mr = new ModeBreakdownRow();
            mr.mode = m;
            mr.label = modeLabel(m);
            mr.minutes = secondsToMinutes(sec);
            mr.users = modeUsers.get(m).size();
            mr.heartbeats = modeHeartbeats.get(m);
            if (CCP_MODES.contains(m)) {
                mr.sharePercent = totalCcpSec > 0 ? round1(sec * 100.0 / totalCcpSec) : 0.0;
            } else {
                int grandSec = totalCcpSec + totalPortalSec;
                mr.sharePercent = grandSec > 0 ? round1(sec * 100.0 / grandSec) : 0.0;
            }
            resp.modeBreakdown.add(mr);
        }

        // 9. Feature breakdown sorted desc
        List<FeatureAcc> sortedFeat = new ArrayList<>(featureMap.values());
        Collections.sort(sortedFeat, new Comparator<FeatureAcc>() {
            @Override
            public int compare(FeatureAcc a, FeatureAcc b) {
                return Integer.compare(b.count, a.count);
            }
        });
        for (FeatureAcc fa : sortedFeat) {
            FeatureBreakdownRow fr = new FeatureBreakdownRow();
            fr.category = fa.category;
            fr.eventType = fa.eventType;
            fr.targetKey = fa.targetKey;
            fr.label = featureLabel(fa.category, fa.eventType, fa.targetKey);
            fr.count = fa.count;
            fr.uniqueUsers = fa.users.size();
            resp.featureBreakdown.add(fr);
        }

        // 10. Center breakdown sorted by CCP minutes desc, then logins desc
        List<CenterAcc> sortedCenters = new ArrayList<>(centerMap.values());
        Collections.sort(sortedCenters, new Comparator<CenterAcc>() {
            @Override
            public int compare(CenterAcc a, CenterAcc b) {
                int c = Integer.compare(b.totalCcpSec(), a.totalCcpSec());
                if (c != 0) return c;
                c = Integer.compare(b.loginCount + b.featureEvents, a.loginCount + a.featureEvents);
                if (c != 0) return c;
                return a.customerName.compareToIgnoreCase(b.customerName);
            }
        });
        for (CenterAcc ca : sortedCenters) {
            CenterBreakdownRow cr = new CenterBreakdownRow();
            cr.customerName = ca.customerName;
            cr.activeUsers = ca.users.size();
            cr.activeDays = ca.activeDays.size();
            cr.ccpMinutes = secondsToMinutes(ca.totalCcpSec());
            cr.pipWidgetMinutes = secondsToMinutes(ca.ccpPipSec + ca.ccpWidgetSec);
            cr.portalMinutes = secondsToMinutes(ca.portalSec);
            cr.featureEvents = ca.featureEvents;
            cr.loginCount = ca.loginCount;
            resp.centerBreakdown.add(cr);
        }

        // 11. User breakdown sorted by CCP minutes desc, then activeDays desc
        List<UserAcc> sortedUsers = new ArrayList<>(userMap.values());
        Collections.sort(sortedUsers, new Comparator<UserAcc>() {
            @Override
            public int compare(UserAcc a, UserAcc b) {
                int c = Integer.compare(b.totalCcpSec(), a.totalCcpSec());
                if (c != 0) return c;
                c = Integer.compare(b.activeDays.size(), a.activeDays.size());
                if (c != 0) return c;
                c = Integer.compare(b.loginCount, a.loginCount);
                if (c != 0) return c;
                return a.username.compareToIgnoreCase(b.username);
            }
        });
        for (UserAcc ua : sortedUsers) {
            UserBreakdownRow ur = new UserBreakdownRow();
            ur.username = ua.username;
            ur.displayName = ua.displayName;
            ur.role = ua.role;
            ur.assignedCenters = new ArrayList<>(ua.assignedCenters);
            ur.activeDays = ua.activeDays.size();
            ur.ccpMinutes = secondsToMinutes(ua.totalCcpSec());
            ur.pipMinutes = secondsToMinutes(ua.pipSec);
            ur.widgetMinutes = secondsToMinutes(ua.widgetSec);
            ur.tabMinutes = secondsToMinutes(ua.tabSec);
            ur.portalMinutes = secondsToMinutes(ua.portalSec);
            ur.loginCount = ua.loginCount;
            ur.featureEvents = ua.featureEvents;
            ur.lastActiveAt = ua.lastActiveAt;
            resp.userBreakdown.add(ur);
        }

        // 12. KPI summary
        UsageKpiDto kpi = resp.kpi;
        kpi.registeredUsers = registeredInScope;
        kpi.activeUsers = allActiveUsersSet.size();
        kpi.ccpActiveUsers = ccpActiveUsersSet.size();
        kpi.adoptionRatePercent = registeredInScope > 0
                ? round1(Math.min(100.0, allActiveUsersSet.size() * 100.0 / registeredInScope))
                : 0.0;

        int retainedUsers = 0;
        for (Set<String> days : userActiveDaysMap.values()) {
            if (days.size() >= 2) retainedUsers++;
        }
        kpi.retentionRatePercent = allActiveUsersSet.size() > 0
                ? round1(retainedUsers * 100.0 / allActiveUsersSet.size())
                : 0.0;
        kpi.avgDau = activeDaysCount > 0 ? round1((double) dauSum / activeDaysCount) : 0.0;
        kpi.todayDau = todayDau;

        int totalCcpMin = secondsToMinutes(totalCcpSec);
        int totalCcpUserDays = 0;
        for (Set<String> days : userCcpDaysMap.values()) {
            totalCcpUserDays += days.size();
        }
        kpi.totalCcpMinutes = totalCcpMin;
        kpi.avgDailyCcpMinutesPerUser = totalCcpUserDays > 0
                ? round1((double) totalCcpSec / 60.0 / totalCcpUserDays)
                : 0.0;
        kpi.totalPortalMinutes = secondsToMinutes(totalPortalSec);
        kpi.pipWidgetSharePercent = totalCcpSec > 0 ? round1(totalPipWidgetSec * 100.0 / totalCcpSec) : 0.0;

        int streamSamples = streamOkTotal + streamErrTotal;
        kpi.streamSampleCount = streamSamples;
        kpi.streamUptimePercent = streamSamples > 0 ? round1(streamOkTotal * 100.0 / streamSamples) : -1.0;

        kpi.selfServiceActionCount = selfServiceActionCount;
        kpi.totalLoginCount = totalLoginCount;
        kpi.featureEventCount = totalFeatureEvents;
        kpi.editRequestTotal = editReqTotal;
        kpi.editRequestApproved = editReqApproved;
        kpi.editRequestAvgLeadMinutes = leadMinCount > 0 ? round1(leadMinSum / leadMinCount) : -1.0;

        List<String> sortedCustList = new ArrayList<>(availableCustomers);
        Collections.sort(sortedCustList);
        resp.availableCustomers = sortedCustList;

        return resp;
    }

    public String exportCsv(String fromDate, String toDate, String roleScope, String customerFilter) {
        UsageSummaryResponse s = getSummary(fromDate, toDate, roleScope, customerFilter);
        StringBuilder sb = new StringBuilder();
        sb.append('\uFEFF'); // UTF-8 BOM for Korean Excel

        sb.append("# TelOps 활용 통계 리포트\r\n");
        sb.append("기간,").append(csv(s.fromDate + " ~ " + s.toDate)).append("\r\n");
        sb.append("대상 역할,").append(csv(roleScopeLabel(s.roleScope))).append("\r\n");
        sb.append("대상 센터,").append(csv(isBlank(s.customerFilter) ? "전체" : s.customerFilter)).append("\r\n");
        sb.append("생성 시각,").append(csv(s.generatedAt)).append("\r\n\r\n");

        sb.append("[핵심 KPI 요약]\r\n");
        sb.append("지표,값\r\n");
        sb.append("등록 활성 계정,").append(s.kpi.registeredUsers).append("명\r\n");
        sb.append("기간 내 활성 사용자,").append(s.kpi.activeUsers).append("명\r\n");
        sb.append("채택률,").append(s.kpi.adoptionRatePercent).append("%\r\n");
        sb.append("재방문율(2일 이상),").append(s.kpi.retentionRatePercent).append("%\r\n");
        sb.append("일평균 활성 사용자(DAU),").append(s.kpi.avgDau).append("명\r\n");
        sb.append("CCP 활성 사용자,").append(s.kpi.ccpActiveUsers).append("명\r\n");
        sb.append("CCP 누적 가동시간,").append(formatHoursMin(s.kpi.totalCcpMinutes)).append("\r\n");
        sb.append("인당 일평균 CCP 가동시간,").append(formatHoursMin((int) Math.round(s.kpi.avgDailyCcpMinutesPerUser))).append("\r\n");
        sb.append("PiP·독립위젯 비중,").append(s.kpi.pipWidgetSharePercent).append("%\r\n");
        sb.append("실시간 스트림 가동률,").append(s.kpi.streamSampleCount > 0 ? s.kpi.streamUptimePercent + "%" : "-").append("\r\n");
        sb.append("포탈 일반 활동시간,").append(formatHoursMin(s.kpi.totalPortalMinutes)).append("\r\n");
        sb.append("총 로그인 횟수,").append(s.kpi.totalLoginCount).append("회\r\n");
        sb.append("셀프서비스·운영 작업 건수,").append(s.kpi.selfServiceActionCount).append("건\r\n");
        sb.append("임시권한 요청/승인,").append(s.kpi.editRequestTotal).append(" / ").append(s.kpi.editRequestApproved).append("건\r\n\r\n");

        sb.append("[센터별 활용 현황]\r\n");
        sb.append("센터명,활성 인원,활성 일수,CCP 총 시간(분),PiP·위젯 시간(분),포탈 활동(분),로그인,기능 이벤트\r\n");
        for (CenterBreakdownRow c : s.centerBreakdown) {
            sb.append(csv(c.customerName)).append(',')
              .append(c.activeUsers).append(',')
              .append(c.activeDays).append(',')
              .append(c.ccpMinutes).append(',')
              .append(c.pipWidgetMinutes).append(',')
              .append(c.portalMinutes).append(',')
              .append(c.loginCount).append(',')
              .append(c.featureEvents).append("\r\n");
        }
        sb.append("\r\n");

        sb.append("[일별 추이]\r\n");
        sb.append("일자,활성 인원,CCP 인원,PiP(분),독립위젯(분),웹상세(분),포탈활동(분),로그인,기능이벤트\r\n");
        for (DailyTrendRow d : s.dailyTrend) {
            sb.append(csv(d.date)).append(',')
              .append(d.activeUsers).append(',')
              .append(d.ccpUsers).append(',')
              .append(d.ccpPipMinutes).append(',')
              .append(d.ccpWidgetMinutes).append(',')
              .append(d.ccpTabMinutes).append(',')
              .append(d.portalMinutes).append(',')
              .append(d.loginCount).append(',')
              .append(d.featureEvents).append("\r\n");
        }
        sb.append("\r\n");

        sb.append("[기능별 활용 건수]\r\n");
        sb.append("분류,기능명,이벤트키,총 횟수,사용자 수\r\n");
        for (FeatureBreakdownRow f : s.featureBreakdown) {
            sb.append(csv(f.category)).append(',')
              .append(csv(f.label)).append(',')
              .append(csv(f.eventType + (isBlank(f.targetKey) ? "" : ":" + f.targetKey))).append(',')
              .append(f.count).append(',')
              .append(f.uniqueUsers).append("\r\n");
        }
        sb.append("\r\n");

        sb.append("[계정별 상세 현황]\r\n");
        sb.append("아이디,이름,역할,담당 센터,활성 일수,CCP 총(분),PiP(분),독립위젯(분),웹상세(분),포탈활동(분),로그인,기능이벤트,최근 활동\r\n");
        for (UserBreakdownRow u : s.userBreakdown) {
            sb.append(csv(u.username)).append(',')
              .append(csv(u.displayName)).append(',')
              .append(csv(u.role)).append(',')
              .append(csv(String.join(" / ", u.assignedCenters))).append(',')
              .append(u.activeDays).append(',')
              .append(u.ccpMinutes).append(',')
              .append(u.pipMinutes).append(',')
              .append(u.widgetMinutes).append(',')
              .append(u.tabMinutes).append(',')
              .append(u.portalMinutes).append(',')
              .append(u.loginCount).append(',')
              .append(u.featureEvents).append(',')
              .append(csv(u.lastActiveAt)).append("\r\n");
        }

        return sb.toString();
    }

    // ==================== Internal Helpers ====================

    private UserMeta loadSingleUserMeta(String username) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT username, display_name, role, is_active, deleted_at, assigned_customers "
                + "FROM users WHERE LOWER(username) = LOWER(?) LIMIT 1",
                username
        );
        if (!rows.isEmpty()) {
            return mapUserMeta(rows.get(0));
        }
        UserMeta fallback = new UserMeta();
        fallback.username = username;
        fallback.displayName = username;
        fallback.role = "STAFF";
        fallback.isActive = true;
        return fallback;
    }

    private Map<String, UserMeta> loadAllUsersMeta() {
        Map<String, UserMeta> map = new LinkedHashMap<>();
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT username, display_name, role, is_active, deleted_at, assigned_customers FROM users"
        );
        for (Map<String, Object> r : rows) {
            UserMeta u = mapUserMeta(r);
            map.put(u.username.toLowerCase(Locale.ROOT), u);
        }
        return map;
    }

    private UserMeta mapUserMeta(Map<String, Object> r) {
        UserMeta u = new UserMeta();
        u.username = str(r.get("username"));
        u.displayName = str(r.get("display_name"));
        if (u.displayName.isEmpty()) u.displayName = u.username;
        u.role = normalizeUpper(str(r.get("role")));
        if (u.role.isEmpty()) u.role = "VIEWER";
        u.isActive = Boolean.TRUE.equals(r.get("is_active"));
        u.deleted = r.get("deleted_at") != null;
        u.assignedCustomers = parseStringList(r.get("assigned_customers"));
        return u;
    }

    private List<String> parseStringList(Object raw) {
        if (raw == null) return new ArrayList<>();
        try {
            List<String> list = mapper.readValue(String.valueOf(raw), new TypeReference<List<String>>() {});
            return list != null ? list : new ArrayList<String>();
        } catch (Exception ex) {
            return new ArrayList<>();
        }
    }

    private static String resolveEffectiveRole(String username, String fallbackRole, Map<String, UserMeta> users) {
        UserMeta u = users.get(username.toLowerCase(Locale.ROOT));
        if (u != null && !isBlank(u.role)) return u.role;
        String r = normalizeUpper(fallbackRole);
        return r.isEmpty() ? "STAFF" : r;
    }

    private static String resolveCenterBucket(String explicitCust, String username, Map<String, UserMeta> users) {
        if (!isBlank(explicitCust)) return explicitCust.trim();
        UserMeta u = users.get(username.toLowerCase(Locale.ROOT));
        if (u != null && u.assignedCustomers.size() == 1 && !isBlank(u.assignedCustomers.get(0))) {
            return u.assignedCustomers.get(0).trim();
        }
        return "전체 센터 / 미지정";
    }

    private static String normalizeRoleScope(String raw) {
        String s = normalizeUpper(raw);
        if ("STAFF".equals(s) || "NON_ADMIN".equals(s) || "ALL".equals(s)) {
            return s;
        }
        return "STAFF";
    }

    private static boolean matchesRoleScope(String role, String scope) {
        String r = normalizeUpper(role);
        if ("ALL".equals(scope)) return true;
        if ("NON_ADMIN".equals(scope)) return !"ADMIN".equals(r);
        return "STAFF".equals(r);
    }

    private static String roleScopeLabel(String scope) {
        if ("ALL".equals(scope)) return "전체 계정";
        if ("NON_ADMIN".equals(scope)) return "실무자 (ADMIN 제외)";
        return "매니저 (STAFF)";
    }

    private static String modeLabel(String mode) {
        if ("CCP_PIP".equals(mode)) return "항상 위(PiP) 위젯";
        if ("CCP_WIDGET".equals(mode)) return "독립 창 위젯";
        if ("CCP_TAB".equals(mode)) return "웹 상세 모니터링";
        if ("PORTAL_ACTIVE".equals(mode)) return "포탈 일반 메뉴";
        return mode;
    }

    private static String featureLabel(String category, String eventType, String targetKey) {
        if ("CCP_LAUNCH_PIP".equals(eventType)) return "CCP 항상 위(PiP) 실행";
        if ("CCP_LAUNCH_WIDGET".equals(eventType)) return "CCP 독립 위젯 실행";
        if ("CCP_OPEN_DETAIL".equals(eventType)) return "CCP 상세 화면 진입";
        if ("CCP_SWITCH_CENTER".equals(eventType)) return "CCP 센터 전환 · 조회";
        if ("CCP_STREAM_ERROR".equals(eventType)) return "CCP 스트림 재연결/오류";
        if ("MENU_VISIT".equals(eventType)) {
            return "메뉴 방문 · " + menuLabel(targetKey);
        }
        return isBlank(targetKey) ? eventType : eventType + " (" + targetKey + ")";
    }

    private static String menuLabel(String tab) {
        if ("dashboard".equals(tab)) return "대시보드";
        if ("ccp".equals(tab)) return "실시간 모니터링";
        if ("unified".equals(tab)) return "통합 생성 · 삭제";
        if ("provision".equals(tab)) return "내선 · CTI";
        if ("person".equals(tab)) return "상담사 관리/배정";
        if ("media".equals(tab)) return "녹취 · STT";
        if ("dialplan".equals(tab)) return "선번장";
        if ("lookup".equals(tab)) return "통합 조회";
        if ("snapshots".equals(tab)) return "스냅샷 · 복구";
        if ("audit".equals(tab)) return "감사 로그";
        if ("admin-requests".equals(tab)) return "임시 권한 요청";
        if ("admin-users".equals(tab)) return "계정 · 소속 관리";
        if ("admin-infra".equals(tab)) return "포탈 관리";
        return isBlank(tab) ? "기타" : tab;
    }

    private static CenterAcc getOrCreateCenterAcc(Map<String, CenterAcc> map, String centerName) {
        CenterAcc acc = map.get(centerName);
        if (acc == null) {
            acc = new CenterAcc(centerName);
            map.put(centerName, acc);
        }
        return acc;
    }

    private static UserAcc getOrCreateUserAcc(
            Map<String, UserAcc> map,
            String username,
            Map<String, UserMeta> users,
            String fallbackDisplay,
            String fallbackRole) {
        String key = username.toLowerCase(Locale.ROOT);
        UserAcc acc = map.get(key);
        if (acc == null) {
            UserMeta um = users.get(key);
            acc = new UserAcc();
            acc.username = um != null ? um.username : username;
            acc.displayName = um != null ? um.displayName : (isBlank(fallbackDisplay) ? username : fallbackDisplay);
            acc.role = um != null ? um.role : fallbackRole;
            if (um != null) {
                acc.assignedCenters.addAll(um.assignedCustomers);
            }
            map.put(key, acc);
        }
        return acc;
    }

    private static void addToSetMap(Map<String, Set<String>> map, String key, String value) {
        Set<String> set = map.get(key);
        if (set == null) {
            set = new HashSet<>();
            map.put(key, set);
        }
        set.add(value);
    }

    private static boolean containsIgnoreCase(List<String> list, String target) {
        for (String item : list) {
            if (item != null && item.equalsIgnoreCase(target)) return true;
        }
        return false;
    }

    private static LocalDate parseLocalDate(String raw, LocalDate fallback) {
        if (isBlank(raw)) return fallback;
        try {
            return LocalDate.parse(raw.trim(), DATE_FMT);
        } catch (Exception ex) {
            return fallback;
        }
    }

    private static int secondsToMinutes(int seconds) {
        if (seconds <= 0) return 0;
        return Math.max(1, (int) Math.round(seconds / 60.0));
    }

    private static double round1(double v) {
        return Math.round(v * 10.0) / 10.0;
    }

    private static String formatHoursMin(int minutes) {
        if (minutes <= 0) return "0분";
        int h = minutes / 60;
        int m = minutes % 60;
        return h > 0 ? (h + "시간 " + m + "분") : (m + "분");
    }

    private static String formatSqlDate(Object raw) {
        if (raw == null) return "";
        if (raw instanceof Date) {
            return ((Date) raw).toLocalDate().format(DATE_FMT);
        }
        String s = String.valueOf(raw);
        return s.length() >= 10 ? s.substring(0, 10) : s;
    }

    private static String formatTs(Object raw) {
        if (raw == null) return "";
        if (raw instanceof Timestamp) {
            SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd HH:mm");
            sdf.setTimeZone(TimeZone.getTimeZone("Asia/Seoul"));
            return sdf.format((Timestamp) raw);
        }
        return String.valueOf(raw);
    }

    private static String formatKstNow() {
        return ZonedDateTime.now(KST).format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss"));
    }

    private static int toInt(Object raw) {
        if (raw instanceof Number) return ((Number) raw).intValue();
        try {
            return raw != null ? Integer.parseInt(String.valueOf(raw)) : 0;
        } catch (Exception ex) {
            return 0;
        }
    }

    private static String str(Object raw) {
        return raw == null ? "" : String.valueOf(raw).trim();
    }

    private static boolean isBlank(String s) {
        return s == null || s.trim().isEmpty();
    }

    private static String normalizeUpper(String s) {
        return s == null ? "" : s.trim().toUpperCase(Locale.ROOT);
    }

    private static String trimMax(String s, int max) {
        if (s == null) return "";
        String t = s.trim();
        return t.length() > max ? t.substring(0, max) : t;
    }

    private static String csv(String s) {
        String safe = s == null ? "" : s;
        return "\"" + safe.replace("\"", "\"\"") + "\"";
    }

    private static class FeatureAcc {
        final String category;
        final String eventType;
        final String targetKey;
        final Set<String> users = new HashSet<>();
        int count;

        FeatureAcc(String category, String eventType, String targetKey) {
            this.category = category;
            this.eventType = eventType;
            this.targetKey = targetKey;
        }
    }

    private static class CenterAcc {
        final String customerName;
        final Set<String> users = new HashSet<>();
        final Set<String> activeDays = new HashSet<>();
        int ccpTabSec;
        int ccpPipSec;
        int ccpWidgetSec;
        int portalSec;
        int featureEvents;
        int loginCount;

        CenterAcc(String customerName) {
            this.customerName = customerName;
        }

        int totalCcpSec() {
            return ccpTabSec + ccpPipSec + ccpWidgetSec;
        }
    }

    private static class UserAcc {
        String username = "";
        String displayName = "";
        String role = "";
        final List<String> assignedCenters = new ArrayList<>();
        final Set<String> activeDays = new HashSet<>();
        int tabSec;
        int pipSec;
        int widgetSec;
        int portalSec;
        int loginCount;
        int featureEvents;
        String lastActiveAt = "";

        int totalCcpSec() {
            return tabSec + pipSec + widgetSec;
        }

        void updateLastActive(String ts) {
            if (!isBlank(ts) && ts.compareTo(lastActiveAt) > 0) {
                lastActiveAt = ts;
            }
        }
    }
}
