package com.gcti.portal.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.genesyslab.platform.applicationblocks.com.objects.CfgAgentLogin;
import com.genesyslab.platform.applicationblocks.com.objects.CfgAgentLoginInfo;
import com.genesyslab.platform.applicationblocks.com.objects.CfgDN;
import com.genesyslab.platform.applicationblocks.com.objects.CfgPerson;
import com.genesyslab.platform.configuration.protocol.types.CfgDNType;
import com.genesyslab.platform.configuration.protocol.types.CfgFlag;
import com.gcti.portal.ccp.service.CcpMetricsCache;
import com.gcti.portal.ccp.service.CcpMetricsCache.ActiveCtiSample;
import com.gcti.portal.dto.UnusedResourceDtos.RecseeDbTestRequest;
import com.gcti.portal.dto.UnusedResourceDtos.RecseeDbTestResponse;
import com.gcti.portal.dto.UnusedResourceDtos.UnusedItemsResponse;
import com.gcti.portal.dto.UnusedResourceDtos.UnusedLookupMapRequest;
import com.gcti.portal.dto.UnusedResourceDtos.UnusedLookupMapResponse;
import com.gcti.portal.dto.UnusedResourceDtos.UnusedPolicyDto;
import com.gcti.portal.dto.UnusedResourceDtos.UnusedPreviewResponse;
import com.gcti.portal.dto.UnusedResourceDtos.UnusedPurgeDeletedRequest;
import com.gcti.portal.dto.UnusedResourceDtos.UnusedResourceItemDto;
import com.gcti.portal.dto.UnusedResourceDtos.UnusedStageRuleDto;
import com.gcti.portal.dto.UnusedResourceDtos.UnusedSyncRunDto;
import com.gcti.portal.dto.UnusedResourceDtos.UnusedSyncStatusResponse;
import com.gcti.portal.psdk.CmCatalogSnapshotLoader;
import com.gcti.portal.psdk.CmCatalogSnapshotLoader.LoadedCatalog;
import com.gcti.portal.service.ApProvisionService.ApAgentHistoryRecord;
import com.gcti.portal.service.ApProvisionService.ApCustomerHistoryResult;
import com.gcti.portal.service.AuthService.UserScope;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.Statement;
import java.sql.Timestamp;
import java.text.SimpleDateFormat;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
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
import java.util.Properties;
import java.util.Set;
import java.util.TreeSet;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import javax.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.jdbc.support.KeyHolder;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

@Service
public class UnusedResourceService {

    private static final Logger log = LoggerFactory.getLogger(UnusedResourceService.class);
    private static final ZoneId KST = ZoneId.of("Asia/Seoul");
    private static final DateTimeFormatter YMD_FMT = DateTimeFormatter.ofPattern("yyyyMMdd");
    private static final DateTimeFormatter YMDHMS_FMT = DateTimeFormatter.ofPattern("yyyyMMddHHmmss");
    private static final DateTimeFormatter ISO_DATE_FMT = DateTimeFormatter.ofPattern("yyyy-MM-dd");

    public static final String RECSEE_DB_CONFIG_KEY = "recsee.db.config";
    public static final String RECSEE_DB_SECRET_KEY = "recsee.db.secret";
    private static final String RECSEE_DB_CRYPTO_DOMAIN = "recsee-db:";
    public static final String POLICY_KEY = "unused.policy";

    private final JdbcTemplate jdbc;
    private final PortalSecretService secretService;
    private final ApProvisionService apService;
    private final CmCatalogSnapshotLoader catalogLoader;
    private final CcpMetricsCache ccpMetricsCache;
    private final AuditService auditService;
    private final ObjectMapper mapper = new ObjectMapper();

    private final ExecutorService syncExecutor = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "unused-resource-sync");
        t.setDaemon(true);
        return t;
    });

    private final AtomicBoolean syncRunning = new AtomicBoolean(false);
    private volatile String currentPhase = "";
    private volatile int progressPercent = 0;
    private volatile String progressMessage = "";
    private volatile String lastAutoSyncDate = "";

    public UnusedResourceService(
            JdbcTemplate jdbc,
            PortalSecretService secretService,
            ApProvisionService apService,
            CmCatalogSnapshotLoader catalogLoader,
            CcpMetricsCache ccpMetricsCache,
            AuditService auditService) {
        this.jdbc = jdbc;
        this.secretService = secretService;
        this.apService = apService;
        this.catalogLoader = catalogLoader;
        this.ccpMetricsCache = ccpMetricsCache;
        this.auditService = auditService;
    }

    @PreDestroy
    public void shutdown() {
        syncExecutor.shutdownNow();
    }

    // ==================== Recsee DB Configuration & Test ====================

    public static class RecseeDbConfig {
        public boolean enabled = true;
        public String host = "10.62.130.219";
        public int port = 5432;
        public String database = "recsee3p";
        public String username = "postgres";
        public String password = "";
        public int statementTimeoutMs = 15000;
        public boolean hasPassword;
        public boolean configured;
    }

    public void saveRecseeDbSecretsFromSettingsMap(Map<String, Object> map) {
        secretService.savePasswordSecretFromMap(map, RECSEE_DB_SECRET_KEY, RECSEE_DB_CRYPTO_DOMAIN);
    }

    public void enrichRecseeDbSettingsView(Map<String, Object> map) {
        if (map == null) return;
        map.remove("password");
        map.remove("clearPassword");
        map.remove("passwordEnc");

        map.putIfAbsent("enabled", true);
        map.putIfAbsent("host", "10.62.130.219");
        map.putIfAbsent("port", 5432);
        map.putIfAbsent("database", "recsee3p");
        map.putIfAbsent("username", "postgres");
        map.putIfAbsent("statementTimeoutMs", 15000);

        boolean hasPw = secretService.hasStoredPassword(RECSEE_DB_SECRET_KEY);
        boolean configured = !str(map.get("host")).isEmpty()
                && !str(map.get("database")).isEmpty()
                && !str(map.get("username")).isEmpty()
                && hasPw;
        map.put("hasPassword", hasPw);
        map.put("configured", configured);
    }

    public RecseeDbConfig loadRecseeDbConfig() {
        Map<String, Object> m = secretService.readSettingMap(RECSEE_DB_CONFIG_KEY);
        RecseeDbConfig cfg = new RecseeDbConfig();
        cfg.enabled = m.get("enabled") == null || Boolean.TRUE.equals(m.get("enabled"));
        cfg.host = strOr(m.get("host"), "10.62.130.219");
        cfg.port = toInt(m.get("port"), 5432);
        cfg.database = strOr(m.get("database"), "recsee3p");
        cfg.username = strOr(m.get("username"), "postgres");
        cfg.statementTimeoutMs = Math.max(3000, Math.min(60000, toInt(m.get("statementTimeoutMs"), 15000)));
        cfg.password = secretService.loadDecryptedPassword(RECSEE_DB_SECRET_KEY, RECSEE_DB_CRYPTO_DOMAIN);
        cfg.hasPassword = !cfg.password.isEmpty();
        cfg.configured = !cfg.host.isEmpty() && !cfg.database.isEmpty() && !cfg.username.isEmpty() && cfg.hasPassword;
        return cfg;
    }

    public RecseeDbTestResponse testRecseeDbConnection(RecseeDbTestRequest req) {
        long startNs = System.nanoTime();
        RecseeDbConfig saved = loadRecseeDbConfig();
        RecseeDbConfig eff = new RecseeDbConfig();
        eff.host = (req != null && !str(req.host).isEmpty()) ? str(req.host) : saved.host;
        eff.port = (req != null && req.port != null && req.port > 0) ? req.port : saved.port;
        eff.database = (req != null && !str(req.database).isEmpty()) ? str(req.database) : saved.database;
        eff.username = (req != null && !str(req.username).isEmpty()) ? str(req.username) : saved.username;
        eff.password = (req != null && req.password != null && !req.password.isEmpty()) ? req.password : saved.password;
        eff.statementTimeoutMs = (req != null && req.statementTimeoutMs != null && req.statementTimeoutMs >= 3000)
                ? req.statementTimeoutMs : saved.statementTimeoutMs;

        RecseeDbTestResponse resp = new RecseeDbTestResponse();
        resp.host = eff.host;
        resp.port = eff.port;
        resp.database = eff.database;

        if (eff.host.isEmpty() || eff.database.isEmpty() || eff.username.isEmpty() || eff.password.isEmpty()) {
            resp.ok = false;
            resp.error = "Recsee DB 호스트, DB명, 사용자명, 비밀번호를 입력하세요.";
            resp.elapsedSeconds = round2((System.nanoTime() - startNs) / 1_000_000_000.0);
            return resp;
        }

        try (Connection conn = openReadOnlyRecseeConnection(eff)) {
            String threeDaysAgo = LocalDate.now(KST).minusDays(3).format(YMD_FMT);
            try (Statement st = conn.createStatement()) {
                try (ResultSet rs = st.executeQuery("SELECT MAX(r_rec_date) FROM rs_recfile WHERE r_rec_date <= '99999999'")) {
                    if (rs.next()) resp.latestRecDate = str(rs.getString(1));
                }
                try (ResultSet rs = st.executeQuery("SELECT COUNT(DISTINCT TRIM(r_ext_num)) FROM rs_ch_info WHERE r_ext_num IS NOT NULL AND TRIM(r_ext_num) <> ''")) {
                    if (rs.next()) resp.registeredChannels = rs.getInt(1);
                }
            }
            try (PreparedStatement ps = conn.prepareStatement(
                    "SELECT COUNT(DISTINCT TRIM(r_ext_num)) FROM rs_recfile WHERE r_rec_date >= ? AND r_rec_date <= '99999999' AND r_ext_num IS NOT NULL AND TRIM(r_ext_num) <> ''")) {
                ps.setString(1, threeDaysAgo);
                try (ResultSet rs = ps.executeQuery()) {
                    if (rs.next()) resp.activeExts3d = rs.getInt(1);
                }
            }
            resp.ok = true;
            resp.summary = String.format(Locale.ROOT,
                    "읽기 전용 연결 성공 · 최신 녹취일 %s · 등록 내선 %d개 · 최근 3일 활성 %d개",
                    resp.latestRecDate.isEmpty() ? "-" : resp.latestRecDate,
                    resp.registeredChannels,
                    resp.activeExts3d);
            auditService.recordSimple("CONNECT", "RecseeDB", "ConnectionTest", eff.host + ":" + eff.port + "/" + eff.database, "", "", resp.summary);
        } catch (Exception ex) {
            resp.ok = false;
            resp.error = ex.getMessage() != null ? ex.getMessage() : ex.getClass().getSimpleName();
            auditService.recordSimple("ERROR", "RecseeDB", "ConnectionTest", eff.host + ":" + eff.port + "/" + eff.database, "", "", resp.error);
        }
        resp.elapsedSeconds = round2((System.nanoTime() - startNs) / 1_000_000_000.0);
        return resp;
    }

    private Connection openReadOnlyRecseeConnection(RecseeDbConfig cfg) throws Exception {
        String url = String.format(Locale.ROOT, "jdbc:postgresql://%s:%d/%s", cfg.host, cfg.port, cfg.database);
        Properties props = new Properties();
        props.setProperty("user", cfg.username);
        props.setProperty("password", cfg.password);
        props.setProperty("connectTimeout", "5");
        props.setProperty("socketTimeout", String.valueOf(Math.max(10, (cfg.statementTimeoutMs / 1000) + 5)));
        props.setProperty("readOnly", "true");
        props.setProperty("ApplicationName", "CallInfraPortal-ReadOnly");
        Connection conn = DriverManager.getConnection(url, props);
        conn.setReadOnly(true);
        try (Statement st = conn.createStatement()) {
            st.execute("SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY");
            st.execute("SET statement_timeout = " + Math.max(3000, cfg.statementTimeoutMs));
        }
        return conn;
    }

    // ==================== Policy Configuration ====================

    public static UnusedPolicyDto defaultPolicy() {
        UnusedPolicyDto p = new UnusedPolicyDto();
        p.recseeBackfillDays = 180;
        p.apBackfillDays = 90;
        p.incrementalLookbackDays = 3;
        p.enableRecseeDb = true;
        p.enableApApi = true;
        p.enableStatAccumulate = true;
        p.autoSyncEnabled = true;
        p.autoSyncHour = 4;
        p.autoSyncMinute = 0;
        p.apBackfillSince = "";
        p.stages = new ArrayList<>(Arrays.asList(
                new UnusedStageRuleDto("normal", "정상", 0, "#10b981"),
                new UnusedStageRuleDto("warn", "주의", 30, "#f59e0b"),
                new UnusedStageRuleDto("long", "장기 미사용", 60, "#f97316"),
                new UnusedStageRuleDto("reclaim", "회수 요망", 90, "#ef4444"),
                new UnusedStageRuleDto("stale", "장기 방치", 180, "#991b1b")
        ));
        return p;
    }

    public UnusedPolicyDto getPolicy() {
        List<String> rows = jdbc.query(
                "SELECT setting_value::text FROM portal_settings WHERE setting_key = ?",
                (rs, rn) -> rs.getString(1), POLICY_KEY);
        if (rows.isEmpty()) return defaultPolicy();
        try {
            UnusedPolicyDto loaded = mapper.readValue(rows.get(0), UnusedPolicyDto.class);
            return sanitizePolicy(loaded);
        } catch (Exception ex) {
            return defaultPolicy();
        }
    }

    public UnusedPolicyDto savePolicy(UnusedPolicyDto incoming) {
        UnusedPolicyDto existing = getPolicy();
        UnusedPolicyDto clean = sanitizePolicy(incoming);
        if (clean.apBackfillSince.isEmpty() && !existing.apBackfillSince.isEmpty()) {
            clean.apBackfillSince = existing.apBackfillSince;
        }
        persistPolicy(clean, auditService.currentUsername());
        auditService.recordSimple("UPDATE", "Portal", "UnusedPolicy", POLICY_KEY, "", "",
                "미사용 자원 정책 저장 (구간 " + clean.stages.size() + "개, 녹취 상한 " + clean.recseeBackfillDays + "일)");
        return clean;
    }

    private void persistPolicy(UnusedPolicyDto policy, String operator) {
        try {
            String json = mapper.writeValueAsString(policy);
            jdbc.update(
                    "INSERT INTO portal_settings (setting_key, setting_value, updated_by, updated_at) VALUES (?, ?::jsonb, ?, NOW()) "
                            + "ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value, updated_by = EXCLUDED.updated_by, updated_at = NOW()",
                    POLICY_KEY, json, strOr(operator, "system"));
        } catch (Exception ex) {
            throw new IllegalStateException("미사용 자원 정책 저장 실패: " + ex.getMessage(), ex);
        }
    }

    private static UnusedPolicyDto sanitizePolicy(UnusedPolicyDto in) {
        UnusedPolicyDto def = defaultPolicy();
        if (in == null) return def;
        UnusedPolicyDto p = new UnusedPolicyDto();
        p.recseeBackfillDays = Math.max(30, Math.min(365, in.recseeBackfillDays > 0 ? in.recseeBackfillDays : 180));
        p.apBackfillDays = Math.max(30, Math.min(180, in.apBackfillDays > 0 ? in.apBackfillDays : 90));
        p.incrementalLookbackDays = Math.max(1, Math.min(30, in.incrementalLookbackDays > 0 ? in.incrementalLookbackDays : 3));
        p.enableRecseeDb = in.enableRecseeDb;
        p.enableApApi = in.enableApApi;
        p.enableStatAccumulate = in.enableStatAccumulate;
        p.autoSyncEnabled = in.autoSyncEnabled;
        p.autoSyncHour = Math.max(0, Math.min(23, in.autoSyncHour));
        p.autoSyncMinute = Math.max(0, Math.min(59, in.autoSyncMinute));
        p.apBackfillSince = str(in.apBackfillSince);

        List<UnusedStageRuleDto> cleanStages = new ArrayList<>();
        Set<String> ids = new HashSet<>();
        if (in.stages != null) {
            for (UnusedStageRuleDto s : in.stages) {
                if (s == null) continue;
                String lbl = str(s.label);
                if (lbl.isEmpty()) continue;
                String id = str(s.id);
                if (id.isEmpty()) id = "stage_" + cleanStages.size();
                while (ids.contains(id)) id = id + "_x";
                ids.add(id);
                String col = str(s.color);
                if (!col.matches("^#[0-9a-fA-F]{6}$")) col = "#64748b";
                cleanStages.add(new UnusedStageRuleDto(id, lbl, Math.max(0, Math.min(3650, s.minDays)), col));
            }
        }
        if (cleanStages.size() < 2) {
            cleanStages = def.stages;
        } else {
            cleanStages.sort(Comparator.comparingInt(a -> a.minDays));
            if (cleanStages.get(0).minDays > 0) {
                cleanStages.get(0).minDays = 0;
            }
        }
        p.stages = cleanStages;
        return p;
    }

    // ==================== Scheduled Tasks ====================

    @Scheduled(cron = "0 * * * * *")
    public void scheduledDailySyncCheck() {
        try {
            UnusedPolicyDto policy = getPolicy();
            if (!policy.autoSyncEnabled) return;
            ZonedDateTime now = ZonedDateTime.now(KST);
            String today = now.format(ISO_DATE_FMT);
            if (today.equals(lastAutoSyncDate)) return;
            if (now.getHour() == policy.autoSyncHour && now.getMinute() == policy.autoSyncMinute) {
                lastAutoSyncDate = today;
                Integer cnt = jdbc.queryForObject("SELECT COUNT(*) FROM resource_activity_summary", Integer.class);
                String mode = (cnt == null || cnt == 0) ? "FULL_BACKFILL" : "INCREMENTAL";
                triggerAsyncSync(mode, "", "scheduler");
            }
        } catch (Exception ex) {
            log.warn("Unused resource scheduled check error: {}", ex.getMessage());
        }
    }

    @Scheduled(initialDelay = 15_000L, fixedDelay = 3_600_000L)
    public void scheduledInitialBackfillIfEmpty() {
        try {
            if (syncRunning.get()) return;
            Integer sumCnt = jdbc.queryForObject("SELECT COUNT(*) FROM resource_activity_summary", Integer.class);
            Integer runCnt = jdbc.queryForObject("SELECT COUNT(*) FROM resource_activity_sync_runs", Integer.class);
            if ((sumCnt != null && sumCnt > 0) || (runCnt != null && runCnt > 0)) return;
            UnusedPolicyDto policy = getPolicy();
            boolean hasRecsee = policy.enableRecseeDb && loadRecseeDbConfig().configured;
            boolean hasAp = policy.enableApApi && apService.loadConfig().configured;
            if (!hasRecsee && !hasAp) return;
            log.info("Unused resource summary is empty on startup; triggering initial FULL_BACKFILL (recsee={}, ap={})", hasRecsee, hasAp);
            triggerAsyncSync("FULL_BACKFILL", "", "startup-init");
        } catch (Exception ex) {
            log.warn("Unused resource initial backfill check skipped: {}", ex.getMessage());
        }
    }

    @Scheduled(fixedDelay = 900_000L, initialDelay = 120_000L)
    public void scheduledStatServerFlush() {
        try {
            UnusedPolicyDto policy = getPolicy();
            if (!policy.enableStatAccumulate) return;
            flushStatServerSamplesOnly();
        } catch (Exception ex) {
            log.debug("StatServer activity flush skipped: {}", ex.getMessage());
        }
    }

    // ==================== Sync Execution ====================

    public UnusedSyncStatusResponse triggerAsyncSync(String rawMode, String customerName, String triggeredBy) {
        String mode = normalizeSyncMode(rawMode);
        String targetCustomer = str(customerName);
        if ("INCREMENTAL".equals(mode)) {
            Integer cnt = jdbc.queryForObject("SELECT COUNT(*) FROM resource_activity_summary", Integer.class);
            if (cnt == null || cnt == 0) {
                mode = "FULL_BACKFILL";
            }
        }
        final String finalMode = mode;
        final String op = strOr(triggeredBy, "system");
        if (!syncRunning.compareAndSet(false, true)) {
            return getSyncStatus();
        }
        currentPhase = "INIT";
        progressPercent = 2;
        progressMessage = "동기화 준비 중...";

        syncExecutor.submit(() -> {
            try {
                executeSyncInternal(finalMode, targetCustomer, op);
            } catch (Exception ex) {
                log.warn("Unused resource sync failed: {}", ex.getMessage(), ex);
            } finally {
                syncRunning.set(false);
            }
        });
        return getSyncStatus();
    }

    public UnusedSyncStatusResponse getSyncStatus() {
        UnusedSyncStatusResponse resp = new UnusedSyncStatusResponse();
        resp.running = syncRunning.get();
        resp.currentPhase = currentPhase;
        resp.progressPercent = progressPercent;
        resp.progressMessage = progressMessage;
        resp.recseeDbConfigured = loadRecseeDbConfig().configured;
        resp.apConfigured = apService.loadConfig().configured;

        SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd HH:mm:ss");
        List<UnusedSyncRunDto> runs = jdbc.query(
                "SELECT id, sync_mode, triggered_by, started_at, finished_at, status, "
                        + "recsee_exts_count, ap_centers_ok, ap_centers_skip, ap_centers_err, "
                        + "ap_agents_count, stat_agents_count, total_resources, summary, details::text "
                        + "FROM resource_activity_sync_runs ORDER BY started_at DESC LIMIT 12",
                (rs, rn) -> {
                    UnusedSyncRunDto d = new UnusedSyncRunDto();
                    d.id = rs.getLong("id");
                    d.syncMode = str(rs.getString("sync_mode"));
                    d.triggeredBy = str(rs.getString("triggered_by"));
                    Timestamp st = rs.getTimestamp("started_at");
                    Timestamp ft = rs.getTimestamp("finished_at");
                    d.startedAt = st != null ? sdf.format(st) : "";
                    d.finishedAt = ft != null ? sdf.format(ft) : "";
                    d.status = str(rs.getString("status"));
                    d.recseeExtsCount = rs.getInt("recsee_exts_count");
                    d.apCentersOk = rs.getInt("ap_centers_ok");
                    d.apCentersSkip = rs.getInt("ap_centers_skip");
                    d.apCentersErr = rs.getInt("ap_centers_err");
                    d.apAgentsCount = rs.getInt("ap_agents_count");
                    d.statAgentsCount = rs.getInt("stat_agents_count");
                    d.totalResources = rs.getInt("total_resources");
                    d.summary = str(rs.getString("summary"));
                    String detJson = rs.getString("details");
                    if (detJson != null && !detJson.trim().isEmpty()) {
                        try {
                            d.details = mapper.readValue(detJson, new TypeReference<LinkedHashMap<String, Object>>() {});
                        } catch (Exception ignored) {}
                    }
                    return d;
                });
        resp.recentRuns = runs;
        for (UnusedSyncRunDto r : runs) {
            if (!"RUNNING".equalsIgnoreCase(r.status)) {
                resp.lastSyncAt = !r.finishedAt.isEmpty() ? r.finishedAt : r.startedAt;
                resp.lastSyncMode = r.syncMode;
                resp.lastSyncStatus = r.status;
                resp.lastSyncSummary = r.summary;
                break;
            }
        }
        return resp;
    }

    private static class CatalogContext {
        Map<String, String> extToCustomer = new HashMap<>();
        Map<String, ConfigPersonInfo> personByEmpLower = new HashMap<>();
        Map<String, ConfigPersonInfo> personByUserLower = new HashMap<>();
        Map<String, ConfigPersonInfo> personByLogin = new HashMap<>();
        List<ConfigPersonInfo> allPersons = new ArrayList<>();
        Set<String> allConfigExts = new LinkedHashSet<>();
    }

    private static class ConfigPersonInfo {
        String customer = "";
        String empId = "";
        String userName = "";
        String displayName = "";
        String ctiLogin = "";
    }

    private static class RecseeUserMeta {
        String userId = "";
        String userName = "";
        String ctiId = "";
        String extNo = "";
        String empId = "";
    }

    private static class RecseeActivityHit {
        Timestamp lastAt;
        int count;
    }

    private void executeSyncInternal(String mode, String targetCustomer, String operator) {
        long runId = insertSyncRun(mode, operator);
        UnusedPolicyDto policy = getPolicy();
        Map<String, Object> details = new LinkedHashMap<>();
        List<String> notes = new ArrayList<>();
        List<String> errors = new ArrayList<>();

        int recseeExtsCount = 0;
        int apOk = 0;
        int apSkip = 0;
        int apErr = 0;
        int apAgentsCount = 0;
        int statAgentsCount = 0;

        try {
            // 1. Load Config / DialPlan customer mapping
            currentPhase = "CATALOG";
            progressPercent = 10;
            progressMessage = "Genesys Config · 고객사 매핑 로드 중...";
            CatalogContext catCtx = loadCatalogContext();

            // 2. Recsee DB Collection
            Map<String, RecseeActivityHit> recByExt = new LinkedHashMap<>();
            Map<String, RecseeActivityHit> recByUserLower = new LinkedHashMap<>();
            Map<String, RecseeUserMeta> recUsersByLower = new LinkedHashMap<>();
            Set<String> recRegisteredExts = new LinkedHashSet<>();

            if (policy.enableRecseeDb && !"CENTER_AP".equals(mode)) {
                RecseeDbConfig rdb = loadRecseeDbConfig();
                if (rdb.enabled && rdb.configured) {
                    currentPhase = "RECSEE_DB";
                    progressPercent = 25;
                    int lookback = "FULL_BACKFILL".equals(mode) ? policy.recseeBackfillDays : policy.incrementalLookbackDays;
                    progressMessage = "Recsee DB 조회 중 (최근 " + lookback + "일)...";
                    try {
                        collectRecseeDb(rdb, lookback, recRegisteredExts, recByExt, recByUserLower, recUsersByLower);
                        recseeExtsCount = Math.max(recRegisteredExts.size(), recByExt.size());
                        notes.add("Recsee DB: 등록내선 " + recRegisteredExts.size() + " / 최근 " + lookback + "일 활성 " + recByExt.size());
                    } catch (Exception ex) {
                        errors.add("Recsee DB 오류: " + ex.getMessage());
                        log.warn("Recsee DB sync error: {}", ex.getMessage());
                    }
                } else {
                    notes.add("Recsee DB 미설정(건너뜀)");
                }
            }

            // Upsert EXT rows (Recsee channels + Config Agent DNs)
            if (!"CENTER_AP".equals(mode)) {
                currentPhase = "UPSERT_EXT";
                progressPercent = 42;
                progressMessage = "내선 · 녹취 활동 집계 저장 중...";
                Set<String> allExts = new LinkedHashSet<>();
                allExts.addAll(recRegisteredExts);
                allExts.addAll(recByExt.keySet());
                allExts.addAll(catCtx.allConfigExts);

                for (String ext : allExts) {
                    String cust = catCtx.extToCustomer.getOrDefault(ext, "");
                    RecseeActivityHit hit = recByExt.get(ext);
                    List<String> srcs = new ArrayList<>();
                    if (recRegisteredExts.contains(ext) || hit != null) srcs.add("RECSEE");
                    if (catCtx.allConfigExts.contains(ext)) srcs.add("CONFIG");
                    upsertActivityRow(
                            "EXT",
                            cust,
                            ext,
                            ext,
                            ext,
                            "",
                            "",
                            "",
                            "",
                            srcs,
                            hit != null ? hit.lastAt : null,
                            hit != null ? hit.count : 0,
                            null,
                            0,
                            null,
                            "FULL_BACKFILL".equals(mode));
                }
            }

            // 3. AP API Collection
            Set<String> seenApKeys = new HashSet<>();
            if (policy.enableApApi) {
                currentPhase = "AP_API";
                progressPercent = 55;
                List<String> targetCenters;
                if ("CENTER_AP".equals(mode) && !targetCustomer.isEmpty()) {
                    targetCenters = Collections.singletonList(targetCustomer);
                } else {
                    // Deduplicate by AP server URL so shared APs (2+ centers) are fetched once without password-rotation races
                    List<ApProvisionService.ApSyncTarget> uniqueTargets = apService.listUniqueApSyncTargets();
                    targetCenters = new ArrayList<>();
                    for (ApProvisionService.ApSyncTarget t : uniqueTargets) {
                        if (!str(t.primaryCustomer).isEmpty()) {
                            targetCenters.add(t.primaryCustomer);
                        }
                    }
                }

                LocalDate today = LocalDate.now(KST);
                int apDays;
                if ("FULL_BACKFILL".equals(mode)) {
                    apDays = policy.apBackfillDays;
                } else if ("CENTER_AP".equals(mode) && !targetCustomer.isEmpty()) {
                    Integer existingAp = jdbc.queryForObject(
                            "SELECT COUNT(*) FROM resource_activity_summary WHERE resource_type = 'AGENT' AND LOWER(customer_name) = LOWER(?) AND ap_agent_id <> ''",
                            Integer.class, targetCustomer);
                    apDays = (existingAp == null || existingAp == 0) ? policy.apBackfillDays : policy.incrementalLookbackDays;
                } else {
                    apDays = policy.incrementalLookbackDays;
                }
                final LocalDate fromDate = today.minusDays(Math.max(1, apDays - 1));
                final LocalDate toDate = today;

                if (!targetCenters.isEmpty()) {
                    ExecutorService pool = Executors.newFixedThreadPool(Math.min(4, targetCenters.size()));
                    List<String> skippedCenters = Collections.synchronizedList(new ArrayList<>());
                    List<String> failedCenters = Collections.synchronizedList(new ArrayList<>());
                    AtomicInteger doneCount = new AtomicInteger(0);
                    int totalC = targetCenters.size();

                    try {
                        List<Callable<ApCustomerHistoryResult>> tasks = new ArrayList<>();
                        for (String cname : targetCenters) {
                            tasks.add(() -> {
                                ApCustomerHistoryResult r = apService.fetchLoginHistoryForCustomer(cname, fromDate, toDate);
                                int d = doneCount.incrementAndGet();
                                progressPercent = 55 + (int) Math.round((d * 30.0) / Math.max(1, totalC));
                                progressMessage = String.format(Locale.ROOT, "AP 로그인 이력 수집 중 (%d/%d · %s)...", d, totalC, cname);
                                return r;
                            });
                        }
                        List<Future<ApCustomerHistoryResult>> futures = pool.invokeAll(tasks);
                        for (Future<ApCustomerHistoryResult> f : futures) {
                            ApCustomerHistoryResult r = f.get();
                            if (r == null) continue;
                            if (r.skipped) {
                                apSkip++;
                                skippedCenters.add(r.customerName + "(" + r.skipReason + ")");
                                continue;
                            }
                            if (!r.ok) {
                                apErr++;
                                failedCenters.add(r.customerName + ": " + r.error);
                                continue;
                            }
                            apOk++;
                            for (ApAgentHistoryRecord ag : r.agents) {
                                if (ag.systemAdmin) continue;
                                apAgentsCount++;
                                String aid = str(ag.agentId);
                                String aidLower = aid.toLowerCase(Locale.ROOT);
                                String cti = str(ag.agentCtiId);
                                String dn = normalizeRealDn(ag.agentDN);

                                ConfigPersonInfo cp = matchConfigPerson(catCtx, aid, cti);
                                String empId = cp != null ? cp.empId : "";
                                String uname = cp != null ? cp.userName : "";
                                String disp = !str(ag.agentNm).isEmpty() ? str(ag.agentNm) : (cp != null ? cp.displayName : aid);

                                // Cross-match Recsee activity by userId / empId / cti / ext
                                RecseeActivityHit recHit = findBestRecseeHit(recByUserLower, recByExt, aid, empId, uname, cti, dn);
                                Timestamp apTs = ag.lastLoginAtMs > 0L ? new Timestamp(ag.lastLoginAtMs) : null;

                                List<String> srcs = new ArrayList<>();
                                srcs.add("AP");
                                if (cp != null) srcs.add("CONFIG");
                                if (recHit != null) srcs.add("RECSEE");

                                // Prefer matched Genesys Config center so agents on a shared AP map to their own center
                                String custName = (cp != null && !str(cp.customer).isEmpty())
                                        ? str(cp.customer)
                                        : (!r.customerName.isEmpty() ? r.customerName : "");
                                upsertActivityRow(
                                        "AGENT",
                                        custName,
                                        aid,
                                        disp,
                                        dn,
                                        !cti.isEmpty() ? cti : (cp != null ? cp.ctiLogin : ""),
                                        aid,
                                        empId,
                                        uname,
                                        srcs,
                                        recHit != null ? recHit.lastAt : null,
                                        recHit != null ? recHit.count : 0,
                                        apTs,
                                        ag.loginCount,
                                        null,
                                        "FULL_BACKFILL".equals(mode));

                                seenApKeys.add((custName + "|" + aidLower).toLowerCase(Locale.ROOT));
                                if (!empId.isEmpty()) seenApKeys.add((custName + "|" + empId.toLowerCase(Locale.ROOT)).toLowerCase(Locale.ROOT));
                                if (!cti.isEmpty()) seenApKeys.add("CTI|" + cti);

                                // Also enrich EXT row with AP login timestamp if agent has a real DN
                                if (!dn.isEmpty() && apTs != null) {
                                    upsertActivityRow(
                                            "EXT",
                                            !custName.isEmpty() ? custName : catCtx.extToCustomer.getOrDefault(dn, ""),
                                            dn,
                                            !disp.isEmpty() ? (dn + " (" + disp + ")") : dn,
                                            dn,
                                            cti,
                                            aid,
                                            empId,
                                            uname,
                                            Collections.singletonList("AP"),
                                            null,
                                            0,
                                            apTs,
                                            ag.loginCount,
                                            null,
                                            false);
                                }
                            }
                        }
                    } finally {
                        pool.shutdownNow();
                    }

                    if (!skippedCenters.isEmpty()) details.put("apSkippedCenters", skippedCenters);
                    if (!failedCenters.isEmpty()) details.put("apFailedCenters", failedCenters);
                    notes.add(String.format(Locale.ROOT, "AP API: 성공 %d / 제외 %d / 오류 %d (계정 %d명)", apOk, apSkip, apErr, apAgentsCount));

                    if ("FULL_BACKFILL".equals(mode) && apOk > 0 && policy.apBackfillSince.isEmpty()) {
                        policy.apBackfillSince = fromDate.format(ISO_DATE_FMT);
                        persistPolicy(policy, operator);
                    }
                }
            }

            // 4. Seed Config Persons (including AP-less centers!) matched with Recsee DB
            if (!"CENTER_AP".equals(mode)) {
                currentPhase = "UPSERT_PERSON";
                progressPercent = 88;
                progressMessage = "Genesys 상담사(Person) 및 비-AP 센터 매핑 중...";
                for (ConfigPersonInfo cp : catCtx.allPersons) {
                    String key = !cp.empId.isEmpty() ? cp.empId : (!cp.userName.isEmpty() ? cp.userName : cp.ctiLogin);
                    if (key.isEmpty()) continue;
                    String checkK1 = (cp.customer + "|" + key).toLowerCase(Locale.ROOT);
                    String checkK2 = (!cp.userName.isEmpty() ? (cp.customer + "|" + cp.userName).toLowerCase(Locale.ROOT) : "");
                    if (seenApKeys.contains(checkK1)
                            || (!checkK2.isEmpty() && seenApKeys.contains(checkK2))
                            || (!cp.ctiLogin.isEmpty() && seenApKeys.contains("CTI|" + cp.ctiLogin))) {
                        continue;
                    }
                    RecseeUserMeta ru = findRecseeUserMeta(recUsersByLower, cp.empId, cp.userName, cp.ctiLogin);
                    String ext = ru != null ? normalizeRealDn(ru.extNo) : "";
                    RecseeActivityHit recHit = findBestRecseeHit(recByUserLower, recByExt, cp.empId, cp.userName, "", cp.ctiLogin, ext);

                    List<String> srcs = new ArrayList<>();
                    srcs.add("CONFIG");
                    if (recHit != null || ru != null) srcs.add("RECSEE");

                    upsertActivityRow(
                            "AGENT",
                            cp.customer,
                            key,
                            !cp.displayName.isEmpty() ? cp.displayName : key,
                            ext,
                            cp.ctiLogin,
                            "",
                            cp.empId,
                            cp.userName,
                            srcs,
                            recHit != null ? recHit.lastAt : null,
                            recHit != null ? recHit.count : 0,
                            null,
                            0,
                            null,
                            "FULL_BACKFILL".equals(mode));
                }
            }

            // 5. Stat Server Live Active Flush
            if (policy.enableStatAccumulate) {
                currentPhase = "STAT_SERVER";
                progressPercent = 94;
                progressMessage = "Stat Server 실시간 활동 누적 중...";
                statAgentsCount = flushStatServerSamplesOnly();
            }

            Integer totalRows = jdbc.queryForObject("SELECT COUNT(*) FROM resource_activity_summary", Integer.class);
            int totalRes = totalRows != null ? totalRows : 0;

            String status = errors.isEmpty() ? (apErr > 0 ? "PARTIAL" : "SUCCESS") : "PARTIAL";
            if (!errors.isEmpty() && recseeExtsCount == 0 && apOk == 0) status = "ERROR";
            String summary = String.join(" · ", notes);
            if (!errors.isEmpty()) {
                summary = (summary.isEmpty() ? "" : summary + " · ") + String.join("; ", errors);
            }
            if (summary.isEmpty()) summary = "동기화 완료";

            currentPhase = "DONE";
            progressPercent = 100;
            progressMessage = summary;
            finishSyncRun(runId, status, recseeExtsCount, apOk, apSkip, apErr, apAgentsCount, statAgentsCount, totalRes, summary, details);
            auditService.recordWithOperator(operator, "SYNC", "UnusedResources", mode, targetCustomer, "", "", summary, null);
        } catch (Exception ex) {
            currentPhase = "ERROR";
            progressPercent = 100;
            progressMessage = "동기화 오류: " + ex.getMessage();
            details.put("exception", ex.getMessage());
            finishSyncRun(runId, "ERROR", recseeExtsCount, apOk, apSkip, apErr, apAgentsCount, statAgentsCount, 0,
                    "동기화 실패: " + ex.getMessage(), details);
        }
    }

    private int flushStatServerSamplesOnly() {
        List<ActiveCtiSample> samples = ccpMetricsCache.snapshotActiveCtiSamples();
        if (samples.isEmpty()) return 0;
        int updated = 0;
        for (ActiveCtiSample s : samples) {
            if (s.seenAtMs <= 0L) continue;
            Timestamp ts = new Timestamp(s.seenAtMs);
            String emp = str(s.employeeId);
            String login = str(s.loginId);
            String dn = normalizeRealDn(s.dnId);
            String cust = str(s.customerName);
            if (!emp.isEmpty() || !login.isEmpty()) {
                int n = jdbc.update(
                        "UPDATE resource_activity_summary SET "
                                + "last_cti_seen_at = GREATEST(COALESCE(last_cti_seen_at, ?), ?), "
                                + "last_active_at = GREATEST(COALESCE(last_active_at, ?), ?), "
                                + "updated_at = NOW() "
                                + "WHERE resource_type = 'AGENT' AND ("
                                + "(? <> '' AND (LOWER(person_emp_id) = LOWER(?) OR LOWER(resource_key) = LOWER(?) OR LOWER(ap_agent_id) = LOWER(?))) "
                                + "OR (? <> '' AND cti_login_id = ?))",
                        ts, ts, ts, ts, emp, emp, emp, emp, login, login);
                if (n > 0) updated += n;
            }
            if (!dn.isEmpty()) {
                jdbc.update(
                        "UPDATE resource_activity_summary SET "
                                + "last_cti_seen_at = GREATEST(COALESCE(last_cti_seen_at, ?), ?), "
                                + "last_active_at = GREATEST(COALESCE(last_active_at, ?), ?), "
                                + "updated_at = NOW() "
                                + "WHERE resource_type = 'EXT' AND ext_num = ?",
                        ts, ts, ts, ts, dn);
            }
            if (updated == 0 && !emp.isEmpty() && !cust.isEmpty()) {
                upsertActivityRow("AGENT", cust, emp, !str(s.name).isEmpty() ? str(s.name) : emp,
                        dn, login, "", emp, "", Collections.singletonList("STAT"),
                        null, 0, null, 0, ts, false);
                updated++;
            }
        }
        return updated;
    }

    private void collectRecseeDb(
            RecseeDbConfig cfg,
            int lookbackDays,
            Set<String> registeredExts,
            Map<String, RecseeActivityHit> byExt,
            Map<String, RecseeActivityHit> byUserLower,
            Map<String, RecseeUserMeta> usersByLower) throws Exception {
        String sinceYmd = LocalDate.now(KST).minusDays(Math.max(1, lookbackDays)).format(YMD_FMT);
        try (Connection conn = openReadOnlyRecseeConnection(cfg)) {
            try (Statement st = conn.createStatement();
                 ResultSet rs = st.executeQuery("SELECT DISTINCT TRIM(r_ext_num) FROM rs_ch_info WHERE r_ext_num IS NOT NULL AND TRIM(r_ext_num) <> ''")) {
                while (rs.next()) {
                    String ext = str(rs.getString(1));
                    if (!ext.isEmpty()) registeredExts.add(ext);
                }
            }
            try (Statement st = conn.createStatement();
                 ResultSet rs = st.executeQuery(
                         "SELECT TRIM(r_user_id), TRIM(COALESCE(r_user_name,'')), TRIM(COALESCE(r_cti_id,'')), "
                                 + "TRIM(COALESCE(r_ext_no,'')), TRIM(COALESCE(r_emp_id,'')) "
                                 + "FROM rs_ruser_info WHERE r_user_id IS NOT NULL AND TRIM(r_user_id) <> ''")) {
                while (rs.next()) {
                    RecseeUserMeta u = new RecseeUserMeta();
                    u.userId = str(rs.getString(1));
                    u.userName = str(rs.getString(2));
                    u.ctiId = str(rs.getString(3));
                    u.extNo = str(rs.getString(4));
                    u.empId = str(rs.getString(5));
                    if (!u.userId.isEmpty()) usersByLower.put(u.userId.toLowerCase(Locale.ROOT), u);
                    if (!u.empId.isEmpty()) usersByLower.putIfAbsent(u.empId.toLowerCase(Locale.ROOT), u);
                    if (!u.ctiId.isEmpty()) usersByLower.putIfAbsent("cti:" + u.ctiId.toLowerCase(Locale.ROOT), u);
                }
            }
            try (PreparedStatement ps = conn.prepareStatement(
                    "SELECT TRIM(r_ext_num) AS ext, "
                            + "MAX(r_rec_date || LPAD(REGEXP_REPLACE(COALESCE(r_rec_time,'000000'), '[^0-9]', '', 'g'), 6, '0')) AS max_dt, "
                            + "COUNT(*) AS cnt "
                            + "FROM rs_recfile "
                            + "WHERE r_rec_date >= ? AND r_rec_date <= '99999999' "
                            + "AND r_ext_num IS NOT NULL AND TRIM(r_ext_num) <> '' "
                            + "GROUP BY TRIM(r_ext_num)")) {
                ps.setString(1, sinceYmd);
                try (ResultSet rs = ps.executeQuery()) {
                    while (rs.next()) {
                        String ext = str(rs.getString("ext"));
                        Timestamp ts = parseCompactKstTimestamp(rs.getString("max_dt"));
                        if (!ext.isEmpty() && ts != null) {
                            RecseeActivityHit hit = new RecseeActivityHit();
                            hit.lastAt = ts;
                            hit.count = rs.getInt("cnt");
                            byExt.put(ext, hit);
                        }
                    }
                }
            }
            try (PreparedStatement ps = conn.prepareStatement(
                    "SELECT TRIM(r_user_id) AS uid, "
                            + "MAX(r_rec_date || LPAD(REGEXP_REPLACE(COALESCE(r_rec_time,'000000'), '[^0-9]', '', 'g'), 6, '0')) AS max_dt, "
                            + "COUNT(*) AS cnt "
                            + "FROM rs_recfile "
                            + "WHERE r_rec_date >= ? AND r_rec_date <= '99999999' "
                            + "AND r_user_id IS NOT NULL AND TRIM(r_user_id) <> '' "
                            + "GROUP BY TRIM(r_user_id)")) {
                ps.setString(1, sinceYmd);
                try (ResultSet rs = ps.executeQuery()) {
                    while (rs.next()) {
                        String uid = str(rs.getString("uid"));
                        Timestamp ts = parseCompactKstTimestamp(rs.getString("max_dt"));
                        if (!uid.isEmpty() && ts != null) {
                            RecseeActivityHit hit = new RecseeActivityHit();
                            hit.lastAt = ts;
                            hit.count = rs.getInt("cnt");
                            byUserLower.put(uid.toLowerCase(Locale.ROOT), hit);
                        }
                    }
                }
            }
        }
    }

    private CatalogContext loadCatalogContext() {
        CatalogContext ctx = new CatalogContext();
        try {
            LoadedCatalog cat = catalogLoader.load(false, true);
            if (cat != null) {
                for (CfgDN dn : cat.dns) {
                    if (dn == null || dn.getType() != CfgDNType.CFGExtension) continue;
                    String num = str(dn.getNumber());
                    if (num.isEmpty()) continue;
                    String cust = str(cat.inferCustomer(dn.getFolderId(), null));
                    ctx.allConfigExts.add(num);
                    if (!cust.isEmpty()) ctx.extToCustomer.put(num, cust);
                }
                for (CfgPerson p : cat.persons) {
                    if (p == null || p.getIsAgent() != CfgFlag.CFGTrue) continue;
                    ConfigPersonInfo cp = new ConfigPersonInfo();
                    cp.customer = str(cat.inferCustomer(p.getFolderId(), null));
                    cp.empId = str(p.getEmployeeID());
                    cp.userName = str(p.getUserName());
                    String fn = str(p.getFirstName());
                    String ln = str(p.getLastName());
                    cp.displayName = !fn.isEmpty() ? fn : (!ln.isEmpty() ? ln : (!cp.userName.isEmpty() ? cp.userName : cp.empId));
                    if (p.getAgentInfo() != null && p.getAgentInfo().getAgentLogins() != null) {
                        for (CfgAgentLoginInfo ali : p.getAgentInfo().getAgentLogins()) {
                            Integer lDbid = ali.getAgentLoginDBID();
                            CfgAgentLogin al = lDbid != null ? cat.loginByDbid.get(lDbid) : null;
                            if (al != null && !str(al.getLoginCode()).isEmpty()) {
                                cp.ctiLogin = str(al.getLoginCode());
                                break;
                            }
                        }
                    }
                    ctx.allPersons.add(cp);
                    if (!cp.empId.isEmpty()) ctx.personByEmpLower.put(cp.empId.toLowerCase(Locale.ROOT), cp);
                    if (!cp.userName.isEmpty()) ctx.personByUserLower.put(cp.userName.toLowerCase(Locale.ROOT), cp);
                    if (!cp.ctiLogin.isEmpty()) ctx.personByLogin.put(cp.ctiLogin, cp);
                }
                return ctx;
            }
        } catch (Exception ex) {
            log.info("Config live catalog unavailable during unused sync, falling back to latest snapshot: {}", ex.getMessage());
        }

        // Fallback to latest DB snapshot
        List<String> snapIds = jdbc.query(
                "SELECT id FROM config_snapshots ORDER BY created_at DESC LIMIT 1",
                (rs, rn) -> rs.getString(1));
        if (!snapIds.isEmpty()) {
            String sid = snapIds.get(0);
            jdbc.query(
                    "SELECT category, natural_key, name, customer_inferred, fields::text FROM config_snapshot_records WHERE snapshot_id = ? AND category IN ('Agent DN', 'DN', 'Person')",
                    rs -> {
                        String catName = str(rs.getString("category"));
                        String natKey = str(rs.getString("natural_key"));
                        String name = str(rs.getString("name"));
                        String cust = str(rs.getString("customer_inferred"));
                        if ("Agent DN".equals(catName)) {
                            String num = !natKey.isEmpty() ? natKey : name;
                            if (!num.isEmpty()) {
                                ctx.allConfigExts.add(num);
                                if (!cust.isEmpty()) ctx.extToCustomer.put(num, cust);
                            }
                        } else if ("Person".equals(catName)) {
                            ConfigPersonInfo cp = new ConfigPersonInfo();
                            cp.customer = cust;
                            cp.empId = !natKey.isEmpty() ? natKey : name;
                            cp.userName = name;
                            cp.displayName = name;
                            ctx.allPersons.add(cp);
                            if (!cp.empId.isEmpty()) ctx.personByEmpLower.put(cp.empId.toLowerCase(Locale.ROOT), cp);
                            if (!cp.userName.isEmpty()) ctx.personByUserLower.put(cp.userName.toLowerCase(Locale.ROOT), cp);
                        }
                    }, sid);
        }
        return ctx;
    }

    private void upsertActivityRow(
            String resourceType,
            String customerName,
            String resourceKey,
            String displayName,
            String extNum,
            String ctiLoginId,
            String apAgentId,
            String personEmpId,
            String personUsername,
            List<String> newSources,
            Timestamp lastRecAt,
            int recCountWindow,
            Timestamp lastApLoginAt,
            int apLoginWindow,
            Timestamp lastCtiSeenAt,
            boolean overwriteCounts) {
        if (resourceKey == null || resourceKey.trim().isEmpty()) return;
        String cust = str(customerName);
        String rKey = resourceKey.trim();

        // If EXT now has a resolved customer name, remove any stale empty-customer row first
        if ("EXT".equals(resourceType) && !cust.isEmpty()) {
            jdbc.update(
                    "DELETE FROM resource_activity_summary WHERE resource_type = 'EXT' AND customer_name = '' AND resource_key = ?",
                    rKey);
        }

        Timestamp candidateActive = maxTimestamp(lastRecAt, lastApLoginAt, lastCtiSeenAt);
        String srcJson;
        try {
            srcJson = mapper.writeValueAsString(newSources != null ? newSources : Collections.emptyList());
        } catch (Exception ex) {
            srcJson = "[]";
        }

        String recCntExpr = overwriteCounts
                ? "EXCLUDED.rec_count_window"
                : "GREATEST(resource_activity_summary.rec_count_window, EXCLUDED.rec_count_window)";
        String apCntExpr = overwriteCounts
                ? "EXCLUDED.ap_login_window"
                : "GREATEST(resource_activity_summary.ap_login_window, EXCLUDED.ap_login_window)";

        String sql = "INSERT INTO resource_activity_summary ("
                + "resource_type, customer_name, resource_key, display_name, ext_num, cti_login_id, "
                + "ap_agent_id, person_emp_id, person_username, sources, "
                + "last_rec_at, rec_count_window, last_ap_login_at, ap_login_window, last_cti_seen_at, last_active_at, updated_at"
                + ") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?, ?, ?, ?, ?, ?, NOW()) "
                + "ON CONFLICT (resource_type, customer_name, resource_key) DO UPDATE SET "
                + "display_name = CASE WHEN EXCLUDED.display_name <> '' THEN EXCLUDED.display_name ELSE resource_activity_summary.display_name END, "
                + "ext_num = CASE WHEN EXCLUDED.ext_num <> '' THEN EXCLUDED.ext_num ELSE resource_activity_summary.ext_num END, "
                + "cti_login_id = CASE WHEN EXCLUDED.cti_login_id <> '' THEN EXCLUDED.cti_login_id ELSE resource_activity_summary.cti_login_id END, "
                + "ap_agent_id = CASE WHEN EXCLUDED.ap_agent_id <> '' THEN EXCLUDED.ap_agent_id ELSE resource_activity_summary.ap_agent_id END, "
                + "person_emp_id = CASE WHEN EXCLUDED.person_emp_id <> '' THEN EXCLUDED.person_emp_id ELSE resource_activity_summary.person_emp_id END, "
                + "person_username = CASE WHEN EXCLUDED.person_username <> '' THEN EXCLUDED.person_username ELSE resource_activity_summary.person_username END, "
                + "sources = COALESCE((SELECT jsonb_agg(DISTINCT val) FROM jsonb_array_elements_text(resource_activity_summary.sources || EXCLUDED.sources) AS val), '[]'::jsonb), "
                + "last_rec_at = CASE WHEN resource_activity_summary.last_rec_at IS NULL THEN EXCLUDED.last_rec_at WHEN EXCLUDED.last_rec_at IS NULL THEN resource_activity_summary.last_rec_at ELSE GREATEST(resource_activity_summary.last_rec_at, EXCLUDED.last_rec_at) END, "
                + "rec_count_window = " + recCntExpr + ", "
                + "last_ap_login_at = CASE WHEN resource_activity_summary.last_ap_login_at IS NULL THEN EXCLUDED.last_ap_login_at WHEN EXCLUDED.last_ap_login_at IS NULL THEN resource_activity_summary.last_ap_login_at ELSE GREATEST(resource_activity_summary.last_ap_login_at, EXCLUDED.last_ap_login_at) END, "
                + "ap_login_window = " + apCntExpr + ", "
                + "last_cti_seen_at = CASE WHEN resource_activity_summary.last_cti_seen_at IS NULL THEN EXCLUDED.last_cti_seen_at WHEN EXCLUDED.last_cti_seen_at IS NULL THEN resource_activity_summary.last_cti_seen_at ELSE GREATEST(resource_activity_summary.last_cti_seen_at, EXCLUDED.last_cti_seen_at) END, "
                + "last_active_at = CASE WHEN resource_activity_summary.last_active_at IS NULL THEN EXCLUDED.last_active_at WHEN EXCLUDED.last_active_at IS NULL THEN resource_activity_summary.last_active_at ELSE GREATEST(resource_activity_summary.last_active_at, EXCLUDED.last_active_at) END, "
                + "updated_at = NOW()";

        jdbc.update(sql,
                resourceType,
                cust,
                rKey,
                str(displayName),
                str(extNum),
                str(ctiLoginId),
                str(apAgentId),
                str(personEmpId),
                str(personUsername),
                srcJson,
                lastRecAt,
                recCountWindow,
                lastApLoginAt,
                apLoginWindow,
                lastCtiSeenAt,
                candidateActive);
    }

    // ==================== Query APIs ====================

    public UnusedPreviewResponse getPreview(UserScope scope, int limit) {
        UnusedPolicyDto policy = getPolicy();
        int lim = Math.max(1, Math.min(20, limit > 0 ? limit : 5));
        List<UnusedResourceItemDto> all = loadEvaluatedItems(scope, policy);

        UnusedPreviewResponse resp = new UnusedPreviewResponse();
        resp.policy = policy;
        resp.totalTracked = all.size();
        resp.syncRunning = syncRunning.get();
        resp.syncProgressMessage = progressMessage;
        resp.lastSyncAt = fetchLastSyncAt();

        int warnFloor = resolveWarnStageFloor(policy);
        int reclaimFloor = resolveReclaimStageFloor(policy);

        List<UnusedResourceItemDto> candidates = new ArrayList<>();
        for (UnusedResourceItemDto item : all) {
            if (item.recentlyCreated) continue;
            if (item.idleDays >= warnFloor) resp.longIdleCount++;
            if (item.idleDays >= reclaimFloor) resp.reclaimCount++;
            candidates.add(item);
        }
        candidates.sort(longestIdleComparator());
        // Diversify preview across centers on first pass so one block doesn't occupy all 4-5 slots
        List<UnusedResourceItemDto> picked = new ArrayList<>(lim);
        Set<String> seenCenterType = new HashSet<>();
        List<UnusedResourceItemDto> deferred = new ArrayList<>();
        for (UnusedResourceItemDto it : candidates) {
            String key = (it.customerName.isEmpty() ? "__none__" : it.customerName) + "|" + it.resourceType;
            if (seenCenterType.add(key)) {
                picked.add(it);
                if (picked.size() >= lim) break;
            } else {
                deferred.add(it);
            }
        }
        for (UnusedResourceItemDto it : deferred) {
            if (picked.size() >= lim) break;
            picked.add(it);
        }
        resp.items = picked;
        return resp;
    }

    public UnusedItemsResponse listItems(
            UserScope scope,
            String resourceType,
            String customer,
            String stageId,
            Integer minIdleDays,
            String search,
            boolean includeNew,
            int limit) {
        UnusedPolicyDto policy = getPolicy();
        List<UnusedResourceItemDto> all = loadEvaluatedItems(scope, policy);

        UnusedItemsResponse resp = new UnusedItemsResponse();
        resp.policy = policy;
        resp.syncRunning = syncRunning.get();
        resp.lastSyncAt = fetchLastSyncAt();

        for (UnusedStageRuleDto st : policy.stages) {
            resp.stageCounts.put(st.id, 0);
        }
        resp.typeCounts.put("ALL", 0);
        resp.typeCounts.put("EXT", 0);
        resp.typeCounts.put("AGENT", 0);

        TreeSet<String> custSet = new TreeSet<>();
        String rTypeFilter = str(resourceType).toUpperCase(Locale.ROOT);
        if (rTypeFilter.isEmpty()) rTypeFilter = "ALL";
        String custFilter = str(customer);
        if ("전체".equals(custFilter)) custFilter = "";
        String stFilter = str(stageId);
        String qLower = str(search).toLowerCase(Locale.ROOT);

        List<UnusedResourceItemDto> filtered = new ArrayList<>();
        for (UnusedResourceItemDto it : all) {
            if (!includeNew && it.recentlyCreated) continue;
            if (!it.customerName.isEmpty()) custSet.add(it.customerName);
            if (!custFilter.isEmpty() && !custFilter.equalsIgnoreCase(it.customerName)) continue;

            resp.typeCounts.put("ALL", resp.typeCounts.get("ALL") + 1);
            resp.typeCounts.put(it.resourceType, resp.typeCounts.getOrDefault(it.resourceType, 0) + 1);

            if (!"ALL".equals(rTypeFilter) && !rTypeFilter.equalsIgnoreCase(it.resourceType)) continue;
            resp.stageCounts.put(it.stageId, resp.stageCounts.getOrDefault(it.stageId, 0) + 1);

            if (!stFilter.isEmpty() && !"ALL".equalsIgnoreCase(stFilter) && !stFilter.equals(it.stageId)) continue;
            if (minIdleDays != null && it.idleDays < minIdleDays) continue;
            if (!qLower.isEmpty()) {
                String hay = (it.resourceKey + " " + it.displayName + " " + it.customerName + " "
                        + it.extNum + " " + it.ctiLoginId + " " + it.apAgentId + " "
                        + it.personEmpId + " " + it.personUsername).toLowerCase(Locale.ROOT);
                if (!hay.contains(qLower)) continue;
            }
            filtered.add(it);
        }

        filtered.sort(longestIdleComparator());
        resp.totalCount = filtered.size();
        resp.customers = new ArrayList<>(custSet);
        int lim = limit > 0 ? Math.min(limit, 5000) : 1000;
        resp.items = filtered.size() > lim ? new ArrayList<>(filtered.subList(0, lim)) : filtered;
        return resp;
    }

    public UnusedLookupMapResponse lookupMap(UserScope scope, UnusedLookupMapRequest req) {
        UnusedPolicyDto policy = getPolicy();
        UnusedLookupMapResponse resp = new UnusedLookupMapResponse();
        resp.policy = policy;
        resp.lastSyncAt = fetchLastSyncAt();

        if (req == null) return resp;
        Set<String> wantExts = new HashSet<>();
        if (req.extNums != null) {
            for (String e : req.extNums) {
                if (!str(e).isEmpty()) wantExts.add(str(e));
            }
        }
        Set<String> wantAgents = new HashSet<>();
        if (req.agentKeys != null) {
            for (String a : req.agentKeys) {
                if (!str(a).isEmpty()) wantAgents.add(str(a).toLowerCase(Locale.ROOT));
            }
        }
        String custFilter = str(req.customerName);
        if (wantExts.isEmpty() && wantAgents.isEmpty() && custFilter.isEmpty()) return resp;

        List<UnusedResourceItemDto> all = loadEvaluatedItems(scope, policy);
        for (UnusedResourceItemDto it : all) {
            if (!custFilter.isEmpty() && !it.customerName.isEmpty() && !custFilter.equalsIgnoreCase(it.customerName)) {
                if (!"EXT".equals(it.resourceType) || !wantExts.contains(it.extNum)) {
                    continue;
                }
            }
            if ("EXT".equals(it.resourceType)) {
                String k = !it.extNum.isEmpty() ? it.extNum : it.resourceKey;
                if (wantExts.isEmpty() || wantExts.contains(k)) {
                    UnusedResourceItemDto prev = resp.byExt.get(k);
                    if (prev == null || it.idleDays < prev.idleDays) {
                        resp.byExt.put(k, it);
                    }
                }
            } else if ("AGENT".equals(it.resourceType)) {
                List<String> keys = new ArrayList<>();
                if (!it.resourceKey.isEmpty()) keys.add(it.resourceKey);
                if (!it.apAgentId.isEmpty()) keys.add(it.apAgentId);
                if (!it.personEmpId.isEmpty()) keys.add(it.personEmpId);
                if (!it.personUsername.isEmpty()) keys.add(it.personUsername);
                if (!it.ctiLoginId.isEmpty()) keys.add(it.ctiLoginId);
                for (String k : keys) {
                    String kl = k.toLowerCase(Locale.ROOT);
                    if (wantAgents.isEmpty() || wantAgents.contains(kl)) {
                        UnusedResourceItemDto prev = resp.byAgent.get(kl);
                        if (prev == null || it.idleDays < prev.idleDays) {
                            resp.byAgent.put(kl, it);
                        }
                    }
                }
            }
        }
        return resp;
    }

    public int purgeDeleted(UnusedPurgeDeletedRequest req) {
        if (req == null) return 0;
        int deleted = 0;
        if (req.summaryIds != null) {
            for (Long id : req.summaryIds) {
                if (id != null && id > 0) {
                    deleted += jdbc.update("DELETE FROM resource_activity_summary WHERE id = ?", id);
                }
            }
        }
        if (req.extNums != null) {
            for (String ext : req.extNums) {
                String e = str(ext);
                if (!e.isEmpty()) {
                    deleted += jdbc.update("DELETE FROM resource_activity_summary WHERE resource_type = 'EXT' AND (ext_num = ? OR resource_key = ?)", e, e);
                }
            }
        }
        if (req.apAgentIds != null) {
            for (String aid : req.apAgentIds) {
                String a = str(aid);
                if (!a.isEmpty()) {
                    deleted += jdbc.update("DELETE FROM resource_activity_summary WHERE resource_type = 'AGENT' AND (LOWER(ap_agent_id) = LOWER(?) OR LOWER(resource_key) = LOWER(?))", a, a);
                }
            }
        }
        if (req.personEmpIds != null) {
            for (String emp : req.personEmpIds) {
                String p = str(emp);
                if (!p.isEmpty()) {
                    deleted += jdbc.update("DELETE FROM resource_activity_summary WHERE resource_type = 'AGENT' AND (LOWER(person_emp_id) = LOWER(?) OR LOWER(resource_key) = LOWER(?))", p, p);
                }
            }
        }
        if (req.ctiLoginIds != null) {
            for (String cti : req.ctiLoginIds) {
                String c = str(cti);
                if (!c.isEmpty()) {
                    deleted += jdbc.update("DELETE FROM resource_activity_summary WHERE resource_type = 'AGENT' AND cti_login_id = ?", c);
                }
            }
        }
        return deleted;
    }

    private List<UnusedResourceItemDto> loadEvaluatedItems(UserScope scope, UnusedPolicyDto policy) {
        LocalDate today = LocalDate.now(KST);
        SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd HH:mm");
        Map<String, LocalDate> recentCreated = loadRecentlyCreatedMap();

        int apTrackedWindow = policy.apBackfillDays;
        if (!policy.apBackfillSince.isEmpty()) {
            try {
                LocalDate since = LocalDate.parse(policy.apBackfillSince, ISO_DATE_FMT);
                long span = ChronoUnit.DAYS.between(since, today);
                if (span > apTrackedWindow) {
                    apTrackedWindow = (int) Math.min(policy.recseeBackfillDays, span);
                }
            } catch (Exception ignored) {}
        }
        final int effectiveApCap = apTrackedWindow;

        List<UnusedResourceItemDto> rows = jdbc.query(
                "SELECT id, resource_type, customer_name, resource_key, display_name, ext_num, cti_login_id, "
                        + "ap_agent_id, person_emp_id, person_username, sources::text, "
                        + "last_rec_at, rec_count_window, last_ap_login_at, ap_login_window, "
                        + "last_cti_seen_at, last_active_at, updated_at "
                        + "FROM resource_activity_summary",
                (rs, rn) -> {
                    UnusedResourceItemDto d = new UnusedResourceItemDto();
                    d.id = rs.getLong("id");
                    d.resourceType = str(rs.getString("resource_type"));
                    d.customerName = str(rs.getString("customer_name"));
                    d.resourceKey = str(rs.getString("resource_key"));
                    d.displayName = str(rs.getString("display_name"));
                    d.extNum = str(rs.getString("ext_num"));
                    d.ctiLoginId = str(rs.getString("cti_login_id"));
                    d.apAgentId = str(rs.getString("ap_agent_id"));
                    d.personEmpId = str(rs.getString("person_emp_id"));
                    d.personUsername = str(rs.getString("person_username"));
                    String srcRaw = rs.getString("sources");
                    if (srcRaw != null && !srcRaw.trim().isEmpty()) {
                        try {
                            List<String> sl = mapper.readValue(srcRaw, new TypeReference<List<String>>() {});
                            if (sl != null) d.sources = sl;
                        } catch (Exception ignored) {}
                    }
                    Timestamp recAt = rs.getTimestamp("last_rec_at");
                    Timestamp apAt = rs.getTimestamp("last_ap_login_at");
                    Timestamp ctiAt = rs.getTimestamp("last_cti_seen_at");
                    Timestamp actAt = rs.getTimestamp("last_active_at");
                    Timestamp updAt = rs.getTimestamp("updated_at");

                    d.lastRecAt = recAt != null ? sdf.format(recAt) : "";
                    d.recCountWindow = rs.getInt("rec_count_window");
                    d.lastApLoginAt = apAt != null ? sdf.format(apAt) : "";
                    d.apLoginWindow = rs.getInt("ap_login_window");
                    d.lastCtiSeenAt = ctiAt != null ? sdf.format(ctiAt) : "";
                    d.lastActiveAt = actAt != null ? sdf.format(actAt) : "";
                    d.updatedAt = updAt != null ? sdf.format(updAt) : "";

                    boolean hasRecsee = "EXT".equals(d.resourceType) || d.sources.contains("RECSEE");
                    d.capDays = hasRecsee ? policy.recseeBackfillDays : effectiveApCap;

                    if (actAt != null) {
                        LocalDate actDate = actAt.toInstant().atZone(KST).toLocalDate();
                        int diff = (int) Math.max(0L, ChronoUnit.DAYS.between(actDate, today));
                        if (diff >= d.capDays) {
                            d.idleDays = d.capDays;
                            d.overCap = true;
                            d.idleLabel = d.capDays + "일+";
                        } else {
                            d.idleDays = diff;
                            d.overCap = false;
                            d.idleLabel = diff == 0 ? "오늘" : (diff + "일");
                        }
                    } else {
                        LocalDate created = findRecentCreatedDate(recentCreated, d);
                        if (created != null) {
                            int age = (int) Math.max(0L, ChronoUnit.DAYS.between(created, today));
                            d.recentlyCreated = true;
                            d.idleDays = age;
                            d.overCap = false;
                            d.idleLabel = age == 0 ? "신규(오늘)" : ("신규(" + age + "일)");
                        } else {
                            d.idleDays = d.capDays;
                            d.overCap = true;
                            d.idleLabel = d.capDays + "일+";
                        }
                    }

                    UnusedStageRuleDto stage = matchStage(policy.stages, d.idleDays);
                    d.stageId = stage.id;
                    d.stageLabel = stage.label;
                    d.stageColor = stage.color;
                    return d;
                });

        if (scope == null || scope.isUnrestricted()) {
            return rows;
        }
        List<UnusedResourceItemDto> scoped = new ArrayList<>();
        for (UnusedResourceItemDto r : rows) {
            if (!r.customerName.isEmpty() && scope.canAccessCustomer(r.customerName)) {
                scoped.add(r);
            }
        }
        return scoped;
    }

    private Map<String, LocalDate> loadRecentlyCreatedMap() {
        Map<String, LocalDate> map = new HashMap<>();
        try {
            jdbc.query(
                    "SELECT object_name, created_at FROM audit_logs "
                            + "WHERE action = 'CREATE' AND created_at >= NOW() - INTERVAL '30 days' "
                            + "AND object_name IS NOT NULL AND object_name <> '' ORDER BY created_at DESC LIMIT 2000",
                    rs -> {
                        String raw = str(rs.getString("object_name"));
                        Timestamp ts = rs.getTimestamp("created_at");
                        if (raw.isEmpty() || ts == null) return;
                        LocalDate dt = ts.toInstant().atZone(KST).toLocalDate();
                        for (String tok : raw.split("[,\\s;/|()]+")) {
                            String t = tok.trim().toLowerCase(Locale.ROOT);
                            if (t.length() >= 3) {
                                map.putIfAbsent(t, dt);
                            }
                        }
                    });
        } catch (Exception ignored) {
        }
        return map;
    }

    private static LocalDate findRecentCreatedDate(Map<String, LocalDate> map, UnusedResourceItemDto d) {
        if (map.isEmpty()) return null;
        String[] keys = { d.resourceKey, d.extNum, d.apAgentId, d.personEmpId, d.ctiLoginId };
        for (String k : keys) {
            if (k != null && !k.isEmpty()) {
                LocalDate hit = map.get(k.toLowerCase(Locale.ROOT));
                if (hit != null) return hit;
            }
        }
        return null;
    }

    // ==================== Helpers ====================

    private long insertSyncRun(String mode, String operator) {
        KeyHolder kh = new GeneratedKeyHolder();
        jdbc.update(con -> {
            PreparedStatement ps = con.prepareStatement(
                    "INSERT INTO resource_activity_sync_runs (sync_mode, triggered_by, status) VALUES (?, ?, 'RUNNING')",
                    new String[] { "id" });
            ps.setString(1, mode);
            ps.setString(2, operator);
            return ps;
        }, kh);
        Number key = kh.getKey();
        return key != null ? key.longValue() : 0L;
    }

    private void finishSyncRun(
            long id, String status, int recExts, int apOk, int apSkip, int apErr,
            int apAgents, int statAgents, int totalResources, String summary, Map<String, Object> details) {
        if (id <= 0L) return;
        String detJson = "{}";
        try {
            detJson = mapper.writeValueAsString(details != null ? details : Collections.emptyMap());
        } catch (Exception ignored) {}
        jdbc.update(
                "UPDATE resource_activity_sync_runs SET finished_at = NOW(), status = ?, "
                        + "recsee_exts_count = ?, ap_centers_ok = ?, ap_centers_skip = ?, ap_centers_err = ?, "
                        + "ap_agents_count = ?, stat_agents_count = ?, total_resources = ?, summary = ?, details = ?::jsonb "
                        + "WHERE id = ?",
                status, recExts, apOk, apSkip, apErr, apAgents, statAgents, totalResources, str(summary), detJson, id);
        // Keep only the latest 100 runs to guarantee minimal DB footprint
        jdbc.update("DELETE FROM resource_activity_sync_runs WHERE id NOT IN (SELECT id FROM resource_activity_sync_runs ORDER BY started_at DESC LIMIT 100)");
    }

    private String fetchLastSyncAt() {
        SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd HH:mm");
        List<Timestamp> list = jdbc.query(
                "SELECT COALESCE(finished_at, started_at) FROM resource_activity_sync_runs WHERE status <> 'RUNNING' ORDER BY started_at DESC LIMIT 1",
                (rs, rn) -> rs.getTimestamp(1));
        return (!list.isEmpty() && list.get(0) != null) ? sdf.format(list.get(0)) : "";
    }

    private static UnusedStageRuleDto matchStage(List<UnusedStageRuleDto> stages, int idleDays) {
        UnusedStageRuleDto best = stages.get(0);
        for (UnusedStageRuleDto s : stages) {
            if (idleDays >= s.minDays) best = s;
        }
        return best;
    }

    private static int resolveWarnStageFloor(UnusedPolicyDto policy) {
        if (policy.stages.size() >= 2) return policy.stages.get(1).minDays;
        return 30;
    }

    private static int resolveReclaimStageFloor(UnusedPolicyDto policy) {
        if (policy.stages.size() >= 4) return policy.stages.get(3).minDays;
        if (policy.stages.size() >= 2) return policy.stages.get(policy.stages.size() - 1).minDays;
        return 90;
    }

    private static Comparator<UnusedResourceItemDto> longestIdleComparator() {
        return Comparator
                .comparingInt((UnusedResourceItemDto a) -> a.idleDays).reversed()
                .thenComparingInt(a -> a.overCap ? 0 : 1)
                .thenComparingInt(a -> (a.customerName == null || a.customerName.isEmpty()) ? 1 : 0)
                .thenComparing(a -> a.customerName)
                .thenComparing(a -> a.resourceKey);
    }

    private static ConfigPersonInfo matchConfigPerson(CatalogContext ctx, String agentId, String ctiId) {
        if (!str(agentId).isEmpty()) {
            String k = str(agentId).toLowerCase(Locale.ROOT);
            if (ctx.personByEmpLower.containsKey(k)) return ctx.personByEmpLower.get(k);
            if (ctx.personByUserLower.containsKey(k)) return ctx.personByUserLower.get(k);
        }
        if (!str(ctiId).isEmpty() && ctx.personByLogin.containsKey(str(ctiId))) {
            return ctx.personByLogin.get(str(ctiId));
        }
        return null;
    }

    private static RecseeUserMeta findRecseeUserMeta(Map<String, RecseeUserMeta> map, String empId, String userName, String cti) {
        if (!str(empId).isEmpty() && map.containsKey(str(empId).toLowerCase(Locale.ROOT))) {
            return map.get(str(empId).toLowerCase(Locale.ROOT));
        }
        if (!str(userName).isEmpty() && map.containsKey(str(userName).toLowerCase(Locale.ROOT))) {
            return map.get(str(userName).toLowerCase(Locale.ROOT));
        }
        if (!str(cti).isEmpty() && map.containsKey("cti:" + str(cti).toLowerCase(Locale.ROOT))) {
            return map.get("cti:" + str(cti).toLowerCase(Locale.ROOT));
        }
        return null;
    }

    private static RecseeActivityHit findBestRecseeHit(
            Map<String, RecseeActivityHit> byUserLower,
            Map<String, RecseeActivityHit> byExt,
            String id1, String id2, String id3, String cti, String ext) {
        RecseeActivityHit best = null;
        String[] uids = { id1, id2, id3, cti };
        for (String u : uids) {
            if (u == null || u.trim().isEmpty()) continue;
            RecseeActivityHit h = byUserLower.get(u.trim().toLowerCase(Locale.ROOT));
            if (h != null && (best == null || (h.lastAt != null && (best.lastAt == null || h.lastAt.after(best.lastAt))))) {
                best = h;
            }
        }
        if (ext != null && !ext.trim().isEmpty()) {
            RecseeActivityHit h = byExt.get(ext.trim());
            if (h != null && (best == null || (h.lastAt != null && (best.lastAt == null || h.lastAt.after(best.lastAt))))) {
                best = h;
            }
        }
        return best;
    }

    private static Timestamp parseCompactKstTimestamp(String raw) {
        String s = str(raw).replaceAll("[^0-9]", "");
        if (s.length() < 8) return null;
        try {
            if (s.length() >= 14) {
                LocalDateTime ldt = LocalDateTime.parse(s.substring(0, 14), YMDHMS_FMT);
                return Timestamp.from(ldt.atZone(KST).toInstant());
            }
            LocalDate ld = LocalDate.parse(s.substring(0, 8), YMD_FMT);
            return Timestamp.from(ld.atStartOfDay(KST).toInstant());
        } catch (Exception ex) {
            return null;
        }
    }

    private static Timestamp maxTimestamp(Timestamp... tsList) {
        Timestamp best = null;
        for (Timestamp t : tsList) {
            if (t != null && (best == null || t.after(best))) best = t;
        }
        return best;
    }

    private static String normalizeRealDn(String dn) {
        String s = str(dn);
        if (s.isEmpty() || "00000".equals(s) || "000000".equals(s) || "0".equals(s)) return "";
        return s;
    }

    private static String normalizeSyncMode(String raw) {
        String m = str(raw).toUpperCase(Locale.ROOT);
        if ("FULL_BACKFILL".equals(m) || "CENTER_AP".equals(m)) return m;
        return "INCREMENTAL";
    }

    private static String str(Object o) {
        return o == null ? "" : String.valueOf(o).trim();
    }

    private static String strOr(Object o, String fallback) {
        String s = str(o);
        return s.isEmpty() ? fallback : s;
    }

    private static int toInt(Object o, int fallback) {
        if (o == null) return fallback;
        try {
            return Integer.parseInt(String.valueOf(o).trim());
        } catch (Exception ex) {
            return fallback;
        }
    }

    private static double round2(double v) {
        return Math.round(v * 100.0) / 100.0;
    }
}
