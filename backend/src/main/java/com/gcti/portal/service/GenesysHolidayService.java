package com.gcti.portal.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.genesyslab.platform.applicationblocks.com.IConfService;
import com.genesyslab.platform.applicationblocks.com.objects.CfgFolder;
import com.genesyslab.platform.applicationblocks.com.objects.CfgStatDay;
import com.genesyslab.platform.applicationblocks.com.objects.CfgStatTable;
import com.genesyslab.platform.applicationblocks.com.queries.CfgFolderQuery;
import com.genesyslab.platform.applicationblocks.com.queries.CfgStatDayQuery;
import com.genesyslab.platform.applicationblocks.com.queries.CfgStatTableQuery;
import com.genesyslab.platform.commons.collections.KeyValueCollection;
import com.genesyslab.platform.commons.collections.KeyValuePair;
import com.genesyslab.platform.configuration.protocol.types.CfgFlag;
import com.genesyslab.platform.configuration.protocol.types.CfgObjectState;
import com.genesyslab.platform.configuration.protocol.types.CfgObjectType;
import com.genesyslab.platform.configuration.protocol.types.CfgStatDayType;
import com.genesyslab.platform.configuration.protocol.types.CfgStatTableType;
import com.gcti.portal.dto.ApDtos.ApCenterOptionDto;
import com.gcti.portal.dto.ApDtos.ApRegistryEntryDto;
import com.gcti.portal.dto.ApDtos.ApRegistryResponse;
import com.gcti.portal.dto.DialPlanDtos.CustomerDto;
import com.gcti.portal.dto.GenesysHolidayDtos.CleanupCandidateDto;
import com.gcti.portal.dto.GenesysHolidayDtos.CleanupConfigDto;
import com.gcti.portal.dto.GenesysHolidayDtos.CleanupExecuteResponse;
import com.gcti.portal.dto.GenesysHolidayDtos.GenesysHolidaySyncItemRequest;
import com.gcti.portal.dto.GenesysHolidayDtos.GenesysHolidaySyncRequest;
import com.gcti.portal.dto.GenesysHolidayDtos.GenesysHolidaySyncResponse;
import com.gcti.portal.dto.GenesysHolidayDtos.GenesysHolidaysResponse;
import com.gcti.portal.dto.GenesysHolidayDtos.InternalCenterDto;
import com.gcti.portal.dto.GenesysHolidayDtos.InternalCentersResponse;
import com.gcti.portal.dto.GenesysHolidayDtos.StatDayDeleteResponse;
import com.gcti.portal.dto.GenesysHolidayDtos.StatDayDetailDto;
import com.gcti.portal.dto.GenesysHolidayDtos.StatDayEntryDto;
import com.gcti.portal.dto.GenesysHolidayDtos.StatDayListResponse;
import com.gcti.portal.dto.GenesysHolidayDtos.StatDayUpsertRequest;
import com.gcti.portal.dto.GenesysHolidayDtos.StatTableSummaryDto;
import com.gcti.portal.dto.GenesysHolidayDtos.TableHolidayItemDto;
import com.gcti.portal.dto.GenesysHolidayDtos.TableSyncOutcomeDto;
import com.gcti.portal.psdk.CustomerCatalogService;
import com.gcti.portal.psdk.GenesysSessionManager;
import java.nio.charset.Charset;
import java.text.SimpleDateFormat;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Collection;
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
import java.util.TreeSet;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

/**
 * Genesys Config Server CfgStatDay / CfgStatTable holiday management & past-day cleanup.
 * Uses the existing GenesysSessionManager PSDK connection; never touches WISE Oracle directly.
 */
@Service
public class GenesysHolidayService {

    private static final Logger log = LoggerFactory.getLogger(GenesysHolidayService.class);

    public static final String CLEANUP_SETTINGS_KEY = "genesys.holiday.cleanup";
    private static final String UP_SECTION = "WISE_STUDIO";
    private static final ZoneId ZONE_KST = ZoneId.of("Asia/Seoul");
    private static final TimeZone TZ_KST = TimeZone.getTimeZone("Asia/Seoul");
    private static final DateTimeFormatter FMT_YMD = DateTimeFormatter.ofPattern("yyyyMMdd");
    private static final DateTimeFormatter FMT_ISO = DateTimeFormatter.ofPattern("yyyy-MM-dd");
    private static final Pattern RX_YMD = Pattern.compile("^\\d{8}$");
    private static final Charset EUC_KR = Charset.forName("EUC-KR");

    /**
     * Canonical Genesys CME folder names for active DialPlan centers that either have a blank
     * cm_customer_name or represent a distinct sub-center sharing a parent cm_customer_name.
     */
    private static final Map<String, String> DIALPLAN_SUBCENTER_CME_NAMES;
    static {
        Map<String, String> m = new LinkedHashMap<>();
        // Blank cm_customer_name in dialplan_centers (both have live CME Scripts/RSI/DN Groups)
        m.put("lgu+ eos 서비스 안내센터", "유플러스EOS서비스");
        m.put("요요몰", "요요몰");
        // Distinct active sub-centers collapsed under a parent cm_customer_name
        m.put("유플러스 오더", "유플러스오더");
        m.put("교육시설안전원 공제가입 cs센터", "안전원공제처");
        m.put("수능_uhd", "수능UHD");
        m.put("lx하우시스 통합지원 센터", "LX하우시스_통합지원센터");
        m.put("lg생건 직영몰", "LG생활건강_직영몰");
        m.put("lg생건 뷰티", "LG생활건강_뷰티");
        m.put("현대 홈쇼핑 pds", "현대홈쇼핑_PDS");
        m.put("민팃 (안심거래 키오스크)", "민팃_안심거래키오스크");
        m.put("민팃 (관제센터)", "민팃_관제센터");
        DIALPLAN_SUBCENTER_CME_NAMES = Collections.unmodifiableMap(m);
    }

    private static final class ActiveDialPlanRow {
        String project;
        String cmCustomerName;
        String location;
        boolean useIvr;
        String apUrl;
        String notes;
    }

    private final GenesysSessionManager sessionManager;
    private final ApProvisionService apProvisionService;
    private final CustomerCatalogService customerCatalog;
    private final AuditService auditService;
    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper = new ObjectMapper();
    private final Object writeLock = new Object();

    public GenesysHolidayService(
            GenesysSessionManager sessionManager,
            ApProvisionService apProvisionService,
            CustomerCatalogService customerCatalog,
            AuditService auditService,
            JdbcTemplate jdbc) {
        this.sessionManager = sessionManager;
        this.apProvisionService = apProvisionService;
        this.customerCatalog = customerCatalog;
        this.auditService = auditService;
        this.jdbc = jdbc;
    }

    // ==================== Center Master (Config Manager cm_customers Single Source of Truth) ====================

    public InternalCentersResponse listCenters(boolean apOnly) {
        ApRegistryResponse reg = apProvisionService.getRegistry();

        // Map Config customer name (lower) -> AP option & AP URL info from DialPlan/Registry
        Map<String, ApCenterOptionDto> optByLower = new HashMap<>();
        if (reg != null && reg.allCenters != null) {
            for (ApCenterOptionDto opt : reg.allCenters) {
                if (opt != null && notBlank(opt.name)) {
                    optByLower.putIfAbsent(opt.name.trim().toLowerCase(Locale.ROOT), opt);
                }
            }
        }
        Set<String> enabledApCenters = new HashSet<>();
        Map<String, String> apUrlByCenterLower = new HashMap<>();
        if (reg != null && reg.entries != null) {
            for (ApRegistryEntryDto e : reg.entries) {
                if (e == null || e.centers == null) continue;
                String url = notBlank(e.displayUrl) ? e.displayUrl.trim() : safe(e.webUrl).trim();
                for (String cn : e.centers) {
                    if (!notBlank(cn)) continue;
                    String low = cn.trim().toLowerCase(Locale.ROOT);
                    if (notBlank(url)) {
                        apUrlByCenterLower.putIfAbsent(low, url);
                    }
                    if (e.enabled) {
                        enabledApCenters.add(low);
                    }
                }
            }
        }

        // Active DialPlan centers (선번장 운영 중 전체 기준: Config 매핑 86 + 독립 서브센터/미매핑 11 = 97)
        Set<String> activeDialPlanCmLower = new HashSet<>();
        List<ActiveDialPlanRow> activeDpRows = new ArrayList<>();
        try {
            activeDpRows = jdbc.query(
                    "SELECT project, COALESCE(cm_customer_name, ''), COALESCE(location, ''), "
                            + "COALESCE(use_ivr, false), COALESCE(ap_url, ''), COALESCE(notes, '') "
                            + "FROM dialplan_centers "
                            + "WHERE LOWER(TRIM(status)) = 'active' "
                            + "ORDER BY sort_order ASC, id ASC",
                    (rs, rn) -> {
                        ActiveDialPlanRow row = new ActiveDialPlanRow();
                        row.project = safe(rs.getString(1)).trim();
                        row.cmCustomerName = safe(rs.getString(2)).trim();
                        row.location = safe(rs.getString(3)).trim();
                        row.useIvr = rs.getBoolean(4);
                        row.apUrl = safe(rs.getString(5)).trim();
                        row.notes = safe(rs.getString(6)).trim();
                        return row;
                    });
            for (ActiveDialPlanRow row : activeDpRows) {
                if (notBlank(row.cmCustomerName)) {
                    activeDialPlanCmLower.add(row.cmCustomerName.toLowerCase(Locale.ROOT));
                }
            }
        } catch (Exception ex) {
            log.warn("Failed to query active dialplan_centers: {}", ex.getMessage());
        }

        // 1) Config Manager master (cm_customers) filtered by active DialPlan (Config 폴더명 통일)
        List<InternalCenterDto> all = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        for (CustomerDto cust : customerCatalog.loadAllDtos()) {
            if (cust == null || !notBlank(cust.name)) continue;
            String name = cust.name.trim();
            if (name.contains("__TEST__")) continue;
            String low = name.toLowerCase(Locale.ROOT);
            if (!seen.add(low)) continue;
            if (!activeDialPlanCmLower.isEmpty() && !activeDialPlanCmLower.contains(low)) {
                continue;
            }

            ApCenterOptionDto opt = optByLower.get(low);
            String apUrl = (opt != null && notBlank(opt.currentApUrl))
                    ? opt.currentApUrl.trim()
                    : apUrlByCenterLower.getOrDefault(low, "");
            boolean hasAp = notBlank(apUrl);
            if (apOnly && !hasAp) continue;

            InternalCenterDto dto = new InternalCenterDto();
            dto.centerCode = name;
            dto.centerName = name;
            dto.location = notBlank(cust.floor)
                    ? cust.floor.trim()
                    : (opt != null ? safe(opt.location).trim() : "");
            dto.hasAp = hasAp;
            dto.apUrl = apUrl;
            dto.apEnabled = hasAp && enabledApCenters.contains(low);
            dto.useIvr = Boolean.TRUE.equals(cust.useIvr);
            dto.inDialPlan = true;
            dto.note = safe(cust.note);
            all.add(dto);
        }

        // 2) Active DialPlan centers with blank cm_customer_name or distinct CME sub-centers
        for (ActiveDialPlanRow row : activeDpRows) {
            if (!notBlank(row.project)) continue;
            String projLow = row.project.toLowerCase(Locale.ROOT);
            String mappedCmeName = DIALPLAN_SUBCENTER_CME_NAMES.get(projLow);
            String resolvedName = null;
            if (notBlank(mappedCmeName)) {
                resolvedName = mappedCmeName;
            } else if (!notBlank(row.cmCustomerName)) {
                resolvedName = row.project
                        .replaceAll("[\\s/\\\\:*?\"<>|()]+", "_")
                        .replaceAll("_+", "_")
                        .replaceAll("^_+|_+$", "");
            } else if (!seen.contains(row.cmCustomerName.toLowerCase(Locale.ROOT))) {
                resolvedName = row.cmCustomerName;
            }
            if (!notBlank(resolvedName)) continue;
            String low = resolvedName.toLowerCase(Locale.ROOT);
            if (!seen.add(low)) continue;

            ApCenterOptionDto opt = optByLower.get(low);
            if (opt == null) opt = optByLower.get(projLow);
            String apUrl = notBlank(row.apUrl)
                    ? row.apUrl
                    : ((opt != null && notBlank(opt.currentApUrl))
                            ? opt.currentApUrl.trim()
                            : apUrlByCenterLower.getOrDefault(low, apUrlByCenterLower.getOrDefault(projLow, "")));
            boolean hasAp = notBlank(apUrl);
            if (apOnly && !hasAp) continue;

            InternalCenterDto dto = new InternalCenterDto();
            dto.centerCode = resolvedName;
            dto.centerName = resolvedName;
            dto.location = notBlank(row.location)
                    ? row.location
                    : (opt != null ? safe(opt.location).trim() : "");
            dto.hasAp = hasAp;
            dto.apUrl = apUrl;
            dto.apEnabled = hasAp && (enabledApCenters.contains(low) || enabledApCenters.contains(projLow));
            dto.useIvr = row.useIvr;
            dto.inDialPlan = true;
            String dpLabel = "선번장: " + row.project;
            dto.note = notBlank(row.notes) ? (dpLabel + " · " + row.notes) : dpLabel;
            all.add(dto);
        }

        all.sort(Comparator.comparing(c -> c.centerName, String.CASE_INSENSITIVE_ORDER));

        InternalCentersResponse resp = new InternalCentersResponse();
        resp.centers = all;
        resp.totalCount = all.size();
        resp.apCount = (int) all.stream().filter(c -> c.hasAp).count();
        return resp;
    }

    // ==================== Genesys StatTable / StatDay Queries ====================

    public List<StatTableSummaryDto> listStatTables() throws Exception {
        IConfService svc = sessionManager.ensureConnected();
        CfgStatTableQuery tq = new CfgStatTableQuery(svc);
        tq.setTenantDbid(sessionManager.getTenantDbid());
        Collection<CfgStatTable> tables = tq.execute();
        List<StatTableSummaryDto> out = new ArrayList<>();
        if (tables == null) return out;

        for (CfgStatTable t : tables) {
            if (t == null) continue;
            StatTableSummaryDto dto = new StatTableSummaryDto();
            dto.dbid = t.getDBID() != null ? t.getDBID() : 0;
            dto.name = safe(t.getName());
            dto.type = t.getType() != null ? t.getType().toString() : "";
            dto.state = t.getState() != null ? t.getState().toString() : "";
            Collection<Integer> dayIds = t.getStatDayDBIDs();
            if (dayIds != null) {
                dto.statDayDbids.addAll(dayIds);
                dto.statDayCount = dayIds.size();
            }
            out.add(dto);
        }
        out.sort(Comparator.comparing(s -> s.name, String.CASE_INSENSITIVE_ORDER));
        return out;
    }

    public GenesysHolidaysResponse getHolidays(String year) {
        GenesysHolidaysResponse resp = new GenesysHolidaysResponse();
        String normYear = (!notBlank(year) || "all".equalsIgnoreCase(year.trim())) ? "all" : year.trim();
        resp.year = normYear;

        try {
            IConfService svc = sessionManager.ensureConnected();
            int tenantDbid = sessionManager.getTenantDbid();

            CfgStatDayQuery dq = new CfgStatDayQuery(svc);
            dq.setTenantDbid(tenantDbid);
            Collection<CfgStatDay> rawDays = dq.execute();

            Map<Integer, StatDayEntryDto> dayByDbid = new LinkedHashMap<>();
            TreeSet<String> years = new TreeSet<>(Collections.reverseOrder());

            if (rawDays != null) {
                for (CfgStatDay d : rawDays) {
                    if (d == null || d.getDBID() == null) continue;
                    StatDayEntryDto dto = toStatDayDto(d);
                    if (dto == null) continue;
                    dayByDbid.put(dto.dbid, dto);
                    if (dto.date.length() == 8) {
                        years.add(dto.date.substring(0, 4));
                    }
                    if ("all".equals(normYear) || dto.date.startsWith(normYear)) {
                        resp.allStatDays.add(dto);
                    }
                }
            }
            resp.allStatDays.sort(Comparator.comparing((StatDayEntryDto d) -> d.date).reversed()
                    .thenComparing(d -> d.name));

            CfgStatTableQuery tq = new CfgStatTableQuery(svc);
            tq.setTenantDbid(tenantDbid);
            Collection<CfgStatTable> rawTables = tq.execute();

            List<TableHolidayItemDto> tableDtos = new ArrayList<>();
            if (rawTables != null) {
                for (CfgStatTable t : rawTables) {
                    if (t == null) continue;
                    // Only surface SpecialDay tables (or any table if type is CFGSpecialDayTable)
                    if (t.getType() != null && t.getType() != CfgStatTableType.CFGSpecialDayTable) {
                        continue;
                    }
                    TableHolidayItemDto item = new TableHolidayItemDto();
                    item.tableName = safe(t.getName());
                    item.tableDbid = t.getDBID() != null ? t.getDBID() : 0;
                    item.tableType = t.getType() != null ? t.getType().toString() : "";
                    item.tableState = t.getState() != null ? t.getState().toString() : "";

                    Collection<Integer> ids = t.getStatDayDBIDs();
                    if (ids != null) {
                        for (Integer id : ids) {
                            StatDayEntryDto d = dayByDbid.get(id);
                            if (d == null) continue;
                            if (!"all".equals(normYear) && !d.date.startsWith(normYear)) continue;
                            item.days.add(d);
                        }
                    }
                    item.days.sort(Comparator.comparing((StatDayEntryDto d) -> d.date).reversed());
                    tableDtos.add(item);
                }
            }
            tableDtos.sort(Comparator.comparing(t -> t.tableName, String.CASE_INSENSITIVE_ORDER));

            resp.connected = true;
            resp.availableYears.addAll(years);
            resp.tables = tableDtos;
            for (TableHolidayItemDto t : tableDtos) {
                resp.statTableNames.add(t.tableName);
            }
        } catch (Exception ex) {
            log.warn("Failed to load Genesys holidays: {}", ex.getMessage());
            resp.connected = false;
            resp.message = "Genesys Config Server 조회 실패: " + ex.getMessage();
        }
        return resp;
    }

    // ==================== Genesys Holiday Sync (Shortcut Add / Remove) ====================

    public GenesysHolidaySyncResponse syncHolidays(GenesysHolidaySyncRequest req, String actor) throws Exception {
        List<GenesysHolidaySyncItemRequest> items = normalizeSyncItems(req);
        if (items.isEmpty()) {
            throw new IllegalArgumentException("동기화할 휴일 항목이 비어 있습니다.");
        }

        GenesysHolidaySyncResponse resp = new GenesysHolidaySyncResponse();

        synchronized (writeLock) {
            IConfService svc = sessionManager.ensureConnected();
            int tenantDbid = sessionManager.getTenantDbid();

            Integer statDaysFolderDbid = resolveRootFolderDbid(svc, CfgObjectType.CFGStatDay, "Statistical Days", 117);
            Integer statTablesFolderDbid = resolveRootFolderDbid(svc, CfgObjectType.CFGStatTable, "Statistical Tables", 118);

            // Load live snapshot of CfgStatDay & CfgStatTable in tenant once before applying mutations
            Map<Integer, CfgStatDay> daysByDbid = new LinkedHashMap<>();
            Map<String, List<CfgStatDay>> daysByYmd = new HashMap<>();
            Set<String> existingDayNamesLower = new HashSet<>();

            CfgStatDayQuery dq = new CfgStatDayQuery(svc);
            dq.setTenantDbid(tenantDbid);
            Collection<CfgStatDay> allDays = dq.execute();
            if (allDays != null) {
                for (CfgStatDay d : allDays) {
                    if (d == null || d.getDBID() == null) continue;
                    daysByDbid.put(d.getDBID(), d);
                    if (notBlank(d.getName())) {
                        existingDayNamesLower.add(d.getName().trim().toLowerCase(Locale.ROOT));
                    }
                    String ymd = extractYmd(d);
                    if (ymd != null) {
                        daysByYmd.computeIfAbsent(ymd, k -> new ArrayList<>()).add(d);
                    }
                }
            }

            Map<String, CfgStatTable> tablesByLowerName = new HashMap<>();
            CfgStatTableQuery tq = new CfgStatTableQuery(svc);
            tq.setTenantDbid(tenantDbid);
            Collection<CfgStatTable> allTables = tq.execute();
            if (allTables != null) {
                for (CfgStatTable t : allTables) {
                    if (t == null || !notBlank(t.getName())) continue;
                    tablesByLowerName.put(t.getName().trim().toLowerCase(Locale.ROOT), t);
                }
            }

            for (GenesysHolidaySyncItemRequest item : items) {
                String ymd = normalizeYmd(item.date);
                String desc = safe(item.name).trim();
                boolean autoCreate = item.autoCreateMissingTables == null || Boolean.TRUE.equals(item.autoCreateMissingTables);

                List<String> enabledTables = cleanTableNames(item.enabledStatTables);
                List<String> disabledTables = cleanTableNames(item.disabledStatTables);
                // Prevent conflict if same table appears in both enabled & disabled
                Set<String> enabledLower = new HashSet<>();
                for (String t : enabledTables) enabledLower.add(t.toLowerCase(Locale.ROOT));
                disabledTables.removeIf(t -> enabledLower.contains(t.toLowerCase(Locale.ROOT)));

                // Ensure CfgStatDay exists only when we have at least one table to enable
                CfgStatDay targetDay = null;
                String dayEnsureError = null;
                if (!enabledTables.isEmpty()) {
                    try {
                        targetDay = findOrCreateStatDay(
                                svc, tenantDbid, statDaysFolderDbid, ymd, desc,
                                daysByDbid, daysByYmd, existingDayNamesLower);
                    } catch (Exception ex) {
                        dayEnsureError = "CfgStatDay 생성/조회 실패: " + ex.getMessage();
                        log.error("Failed to ensure CfgStatDay for {}: {}", ymd, ex.getMessage());
                    }
                }

                // 1) Enable (add StatDay shortcut to CfgStatTable)
                for (String tblName : enabledTables) {
                    TableSyncOutcomeDto out = new TableSyncOutcomeDto();
                    out.date = ymd;
                    out.tableName = tblName;
                    out.action = "ADD";
                    if (dayEnsureError != null || targetDay == null || targetDay.getDBID() == null) {
                        out.status = "FAILED";
                        out.message = dayEnsureError != null ? dayEnsureError : "CfgStatDay DBID를 확인할 수 없습니다.";
                        resp.results.add(out);
                        continue;
                    }
                    out.statDayDbid = targetDay.getDBID();
                    out.statDayName = safe(targetDay.getName());
                    try {
                        String key = tblName.toLowerCase(Locale.ROOT);
                        CfgStatTable table = tablesByLowerName.get(key);
                        if (table == null) {
                            if (!autoCreate) {
                                out.status = "FAILED";
                                out.message = "CME에 CfgStatTable('" + tblName + "')이 존재하지 않습니다.";
                                resp.results.add(out);
                                continue;
                            }
                            table = createSpecialDayTable(svc, tenantDbid, statTablesFolderDbid, tblName, targetDay.getDBID());
                            tablesByLowerName.put(key, table);
                            out.createdTable = true;
                            out.status = "OK";
                            out.message = "CfgStatTable 신규 생성 및 숏컷 연결 완료";
                        } else {
                            LinkedHashSet<Integer> currentIds = new LinkedHashSet<>();
                            if (table.getStatDayDBIDs() != null) {
                                currentIds.addAll(table.getStatDayDBIDs());
                            }
                            boolean changed = false;
                            if (!currentIds.contains(targetDay.getDBID())) {
                                currentIds.add(targetDay.getDBID());
                                table.setStatDayDBIDs(new ArrayList<>(currentIds));
                                changed = true;
                            }
                            if (table.getState() != CfgObjectState.CFGEnabled) {
                                table.setState(CfgObjectState.CFGEnabled);
                                changed = true;
                            }
                            if (changed) {
                                table.save();
                                out.status = "OK";
                                out.message = "숏컷 추가 완료";
                            } else {
                                out.status = "SKIPPED";
                                out.message = "이미 연결됨";
                            }
                        }
                    } catch (Exception ex) {
                        out.status = "FAILED";
                        out.message = ex.getMessage() != null ? ex.getMessage() : ex.getClass().getSimpleName();
                        log.error("Failed to link StatDay {} to table {}: {}", ymd, tblName, out.message);
                    }
                    resp.results.add(out);
                }

                // 2) Disable (remove StatDay shortcut matching ymd from CfgStatTable)
                for (String tblName : disabledTables) {
                    TableSyncOutcomeDto out = new TableSyncOutcomeDto();
                    out.date = ymd;
                    out.tableName = tblName;
                    out.action = "REMOVE";
                    try {
                        CfgStatTable table = tablesByLowerName.get(tblName.toLowerCase(Locale.ROOT));
                        if (table == null) {
                            out.status = "SKIPPED";
                            out.message = "테이블 미존재";
                            resp.results.add(out);
                            continue;
                        }
                        Collection<Integer> cur = table.getStatDayDBIDs();
                        if (cur == null || cur.isEmpty()) {
                            out.status = "SKIPPED";
                            out.message = "해당 날짜 미등록";
                            resp.results.add(out);
                            continue;
                        }
                        List<Integer> kept = new ArrayList<>();
                        List<Integer> removed = new ArrayList<>();
                        for (Integer did : cur) {
                            CfgStatDay d = daysByDbid.get(did);
                            String dYmd = d != null ? extractYmd(d) : null;
                            if (ymd.equals(dYmd)) {
                                removed.add(did);
                            } else {
                                kept.add(did);
                            }
                        }
                        if (removed.isEmpty()) {
                            out.status = "SKIPPED";
                            out.message = "해당 날짜 미등록";
                        } else {
                            table.setStatDayDBIDs(kept);
                            table.save();
                            out.statDayDbid = removed.get(0);
                            out.status = "OK";
                            out.message = "숏컷 해제 완료 (" + removed.size() + "건)";
                        }
                    } catch (Exception ex) {
                        out.status = "FAILED";
                        out.message = ex.getMessage() != null ? ex.getMessage() : ex.getClass().getSimpleName();
                        log.error("Failed to unlink StatDay {} from table {}: {}", ymd, tblName, out.message);
                    }
                    resp.results.add(out);
                }
            }
        }

        for (TableSyncOutcomeDto r : resp.results) {
            resp.total++;
            if ("OK".equals(r.status)) resp.succeeded++;
            else if ("SKIPPED".equals(r.status)) resp.skipped++;
            else resp.failed++;
        }
        resp.ok = resp.failed == 0;
        resp.partial = resp.failed > 0 && (resp.succeeded > 0 || resp.skipped > 0);

        Map<String, Object> meta = new LinkedHashMap<>();
        meta.put("total", resp.total);
        meta.put("succeeded", resp.succeeded);
        meta.put("skipped", resp.skipped);
        meta.put("failed", resp.failed);
        if (notBlank(req.memo)) meta.put("memo", req.memo.trim());

        auditService.recordWithOperator(
                notBlank(actor) ? actor : auditService.currentUsername(),
                "SYNC",
                "GenesysHoliday",
                "CfgStatTable",
                items.size() == 1 ? items.get(0).date : (items.size() + " dates"),
                "",
                "Statistical Tables",
                String.format("Genesys 휴일 동기화 (성공 %d · 스킵 %d · 실패 %d)", resp.succeeded, resp.skipped, resp.failed),
                meta);

        return resp;
    }

    // ==================== Raw CfgStatDay Master CRUD (View / Create / Update / Delete) ====================

    public StatDayListResponse listStatDays(String year) {
        StatDayListResponse resp = new StatDayListResponse();
        String normYear = (!notBlank(year) || "all".equalsIgnoreCase(year.trim())) ? "all" : year.trim();
        resp.year = normYear;

        try {
            IConfService svc = sessionManager.ensureConnected();
            int tenantDbid = sessionManager.getTenantDbid();

            CfgStatTableQuery tq = new CfgStatTableQuery(svc);
            tq.setTenantDbid(tenantDbid);
            Collection<CfgStatTable> rawTables = tq.execute();
            Map<Integer, List<String>> tablesByDayDbid = new HashMap<>();
            if (rawTables != null) {
                for (CfgStatTable t : rawTables) {
                    if (t == null || t.getStatDayDBIDs() == null) continue;
                    String tname = safe(t.getName()).trim();
                    if (tname.isEmpty()) continue;
                    for (Integer did : t.getStatDayDBIDs()) {
                        tablesByDayDbid.computeIfAbsent(did, k -> new ArrayList<>()).add(tname);
                    }
                }
            }

            CfgStatDayQuery dq = new CfgStatDayQuery(svc);
            dq.setTenantDbid(tenantDbid);
            Collection<CfgStatDay> rawDays = dq.execute();
            TreeSet<String> years = new TreeSet<>(Collections.reverseOrder());

            if (rawDays != null) {
                for (CfgStatDay d : rawDays) {
                    if (d == null || d.getDBID() == null) continue;
                    if (d.getIsDayOfWeek() == CfgFlag.CFGTrue) continue;
                    String ymd = extractYmd(d);
                    if (ymd == null) continue;
                    if (ymd.length() == 8) years.add(ymd.substring(0, 4));
                    if (!"all".equals(normYear) && !ymd.startsWith(normYear)) continue;

                    StatDayDetailDto dto = new StatDayDetailDto();
                    dto.dbid = d.getDBID();
                    dto.name = safe(d.getName());
                    dto.date = ymd;
                    dto.formattedDate = formatYmd(ymd);
                    dto.desc = extractDesc(d, ymd);
                    dto.state = d.getState() != null ? d.getState().toString() : "";
                    dto.enabled = d.getState() == CfgObjectState.CFGEnabled;
                    dto.startTime = d.getStartTime() != null ? d.getStartTime() : 0;
                    dto.endTime = d.getEndTime() != null ? d.getEndTime() : 1439;
                    dto.isDayOfWeek = false;
                    dto.studioManaged = isStudioManaged(d);
                    List<String> linked = tablesByDayDbid.getOrDefault(d.getDBID(), Collections.emptyList());
                    List<String> sortedLinked = new ArrayList<>(linked);
                    sortedLinked.sort(String.CASE_INSENSITIVE_ORDER);
                    dto.linkedTables = sortedLinked;
                    dto.linkedTableCount = sortedLinked.size();
                    resp.items.add(dto);
                }
            }
            resp.items.sort(Comparator.comparing((StatDayDetailDto x) -> x.date).reversed()
                    .thenComparing(x -> x.name, String.CASE_INSENSITIVE_ORDER));
            resp.availableYears.addAll(years);
            resp.totalCount = resp.items.size();
            resp.connected = true;
        } catch (Exception ex) {
            log.warn("Failed to list raw CfgStatDays: {}", ex.getMessage());
            resp.connected = false;
            resp.message = "CfgStatDay 목록 조회 실패: " + ex.getMessage();
        }
        return resp;
    }

    public StatDayDetailDto createStatDay(StatDayUpsertRequest req, String actor) throws Exception {
        if (req == null || !notBlank(req.date)) {
            throw new IllegalArgumentException("날짜(date)를 입력하세요.");
        }
        String ymd = normalizeYmd(req.date);
        String desc = safe(req.desc).trim();
        boolean enabled = req.enabled == null || Boolean.TRUE.equals(req.enabled);

        synchronized (writeLock) {
            IConfService svc = sessionManager.ensureConnected();
            int tenantDbid = sessionManager.getTenantDbid();
            Integer folderDbid = resolveRootFolderDbid(svc, CfgObjectType.CFGStatDay, "Statistical Days", 117);

            CfgStatDayQuery dq = new CfgStatDayQuery(svc);
            dq.setTenantDbid(tenantDbid);
            Collection<CfgStatDay> existing = dq.execute();
            Set<String> existingNamesLower = new HashSet<>();
            if (existing != null) {
                for (CfgStatDay d : existing) {
                    if (d != null && notBlank(d.getName())) {
                        existingNamesLower.add(d.getName().trim().toLowerCase(Locale.ROOT));
                    }
                }
            }

            String customName = safe(req.name).trim();
            String finalName;
            if (notBlank(customName)) {
                finalName = truncateEucKr(customName, 60);
                if (existingNamesLower.contains(finalName.toLowerCase(Locale.ROOT))) {
                    throw new IllegalArgumentException("이미 존재하는 Stat Day 이름입니다: " + finalName);
                }
            } else {
                finalName = buildUniqueStatDayName(ymd, desc, existingNamesLower);
            }

            int yyyy = Integer.parseInt(ymd.substring(0, 4));
            int mm = Integer.parseInt(ymd.substring(4, 6));
            int dd = Integer.parseInt(ymd.substring(6, 8));
            Calendar cal = Calendar.getInstance(TZ_KST);
            cal.clear();
            cal.set(yyyy, mm - 1, dd, 0, 0, 0);

            CfgStatDay day = new CfgStatDay(svc);
            day.setTenantDBID(tenantDbid);
            if (folderDbid != null && folderDbid > 0) day.setFolderId(folderDbid);
            day.setName(finalName);
            day.setType(CfgStatDayType.CFGSDTDefault);
            day.setState(enabled ? CfgObjectState.CFGEnabled : CfgObjectState.CFGDisabled);
            day.setIsDayOfWeek(CfgFlag.CFGFalse);
            day.setDate(cal);
            day.setDay(cal.get(Calendar.DAY_OF_WEEK));
            day.setStartTime(0);
            day.setEndTime(1439);
            day.setMinValue(0);
            day.setMaxValue(100);
            day.setTargetValue(50);
            day.setIntervalLength(15);
            day.setUseFlatRate(CfgFlag.CFGTrue);
            day.setFlatRate(0);
            applyStudioUserProps(day, desc);
            day.save();

            if (day.getDBID() == null) {
                CfgStatDayQuery reload = new CfgStatDayQuery(svc);
                reload.setTenantDbid(tenantDbid);
                reload.setName(finalName);
                CfgStatDay loaded = reload.executeSingleResult();
                if (loaded != null) day = loaded;
            }

            auditService.recordWithOperator(
                    notBlank(actor) ? actor : auditService.currentUsername(),
                    "CREATE",
                    "GenesysHoliday",
                    "CfgStatDay",
                    finalName,
                    "",
                    "Statistical Days",
                    String.format("Stat Day 원본 생성: %s (%s, %s)", finalName, formatYmd(ymd), enabled ? "활성" : "비활성"),
                    null);

            StatDayDetailDto out = new StatDayDetailDto();
            out.dbid = day.getDBID() != null ? day.getDBID() : 0;
            out.name = safe(day.getName());
            out.date = ymd;
            out.formattedDate = formatYmd(ymd);
            out.desc = desc;
            out.state = day.getState() != null ? day.getState().toString() : "";
            out.enabled = day.getState() == CfgObjectState.CFGEnabled;
            out.startTime = 0;
            out.endTime = 1439;
            out.studioManaged = true;
            return out;
        }
    }

    public StatDayDetailDto updateStatDay(int dbid, StatDayUpsertRequest req, String actor) throws Exception {
        if (dbid <= 0 || req == null) {
            throw new IllegalArgumentException("수정할 Stat Day DBID와 요청 데이터가 필요합니다.");
        }

        synchronized (writeLock) {
            IConfService svc = sessionManager.ensureConnected();
            int tenantDbid = sessionManager.getTenantDbid();

            CfgStatDayQuery dq = new CfgStatDayQuery(svc);
            dq.setTenantDbid(tenantDbid);
            Collection<CfgStatDay> allDays = dq.execute();

            CfgStatDay target = null;
            Set<String> otherNamesLower = new HashSet<>();
            if (allDays != null) {
                for (CfgStatDay d : allDays) {
                    if (d == null || d.getDBID() == null) continue;
                    if (d.getDBID() == dbid) {
                        target = d;
                    } else if (notBlank(d.getName())) {
                        otherNamesLower.add(d.getName().trim().toLowerCase(Locale.ROOT));
                    }
                }
            }
            if (target == null) {
                throw new IllegalArgumentException("CfgStatDay (DBID=" + dbid + ")를 찾을 수 없습니다.");
            }

            String oldName = safe(target.getName());
            String curYmd = extractYmd(target);
            String nextYmd = notBlank(req.date) ? normalizeYmd(req.date) : curYmd;
            if (nextYmd == null) {
                throw new IllegalArgumentException("유효한 날짜를 입력하세요.");
            }
            String nextDesc = req.desc != null ? req.desc.trim() : extractDesc(target, nextYmd);

            String nextName = notBlank(req.name)
                    ? truncateEucKr(req.name.trim(), 60)
                    : buildUniqueStatDayName(nextYmd, nextDesc, otherNamesLower);
            if (otherNamesLower.contains(nextName.toLowerCase(Locale.ROOT))) {
                throw new IllegalArgumentException("이미 다른 Stat Day에서 사용 중인 이름입니다: " + nextName);
            }

            int yyyy = Integer.parseInt(nextYmd.substring(0, 4));
            int mm = Integer.parseInt(nextYmd.substring(4, 6));
            int dd = Integer.parseInt(nextYmd.substring(6, 8));
            Calendar cal = Calendar.getInstance(TZ_KST);
            cal.clear();
            cal.set(yyyy, mm - 1, dd, 0, 0, 0);

            target.setName(nextName);
            target.setDate(cal);
            target.setDay(cal.get(Calendar.DAY_OF_WEEK));
            target.setIsDayOfWeek(CfgFlag.CFGFalse);
            if (req.enabled != null) {
                target.setState(Boolean.TRUE.equals(req.enabled) ? CfgObjectState.CFGEnabled : CfgObjectState.CFGDisabled);
            }
            applyStudioUserProps(target, nextDesc);
            target.save();

            // Resolve currently linked tables for response
            List<String> linked = new ArrayList<>();
            CfgStatTableQuery tq = new CfgStatTableQuery(svc);
            tq.setTenantDbid(tenantDbid);
            Collection<CfgStatTable> allTables = tq.execute();
            if (allTables != null) {
                for (CfgStatTable t : allTables) {
                    if (t != null && t.getStatDayDBIDs() != null && t.getStatDayDBIDs().contains(dbid)) {
                        linked.add(safe(t.getName()));
                    }
                }
            }
            linked.sort(String.CASE_INSENSITIVE_ORDER);

            auditService.recordWithOperator(
                    notBlank(actor) ? actor : auditService.currentUsername(),
                    "UPDATE",
                    "GenesysHoliday",
                    "CfgStatDay",
                    nextName,
                    "",
                    "Statistical Days",
                    String.format("Stat Day 원본 수정: %s -> %s (%s, %s)",
                            oldName, nextName, formatYmd(nextYmd),
                            target.getState() == CfgObjectState.CFGEnabled ? "활성" : "비활성"),
                    null);

            StatDayDetailDto out = new StatDayDetailDto();
            out.dbid = dbid;
            out.name = nextName;
            out.date = nextYmd;
            out.formattedDate = formatYmd(nextYmd);
            out.desc = nextDesc;
            out.state = target.getState() != null ? target.getState().toString() : "";
            out.enabled = target.getState() == CfgObjectState.CFGEnabled;
            out.startTime = target.getStartTime() != null ? target.getStartTime() : 0;
            out.endTime = target.getEndTime() != null ? target.getEndTime() : 1439;
            out.studioManaged = true;
            out.linkedTables = linked;
            out.linkedTableCount = linked.size();
            return out;
        }
    }

    public StatDayDeleteResponse deleteStatDay(int dbid, String actor) throws Exception {
        if (dbid <= 0) {
            throw new IllegalArgumentException("삭제할 Stat Day DBID가 유효하지 않습니다.");
        }

        synchronized (writeLock) {
            IConfService svc = sessionManager.ensureConnected();
            int tenantDbid = sessionManager.getTenantDbid();

            CfgStatDayQuery dq = new CfgStatDayQuery(svc);
            dq.setTenantDbid(tenantDbid);
            dq.setDbid(dbid);
            CfgStatDay target = dq.executeSingleResult();
            if (target == null) {
                throw new IllegalArgumentException("CfgStatDay (DBID=" + dbid + ")를 찾을 수 없습니다.");
            }
            String dayName = safe(target.getName());

            // Step 1: Detach DBID shortcut from every referencing CfgStatTable FIRST (Genesys CME requirement)
            List<String> detached = new ArrayList<>();
            CfgStatTableQuery tq = new CfgStatTableQuery(svc);
            tq.setTenantDbid(tenantDbid);
            Collection<CfgStatTable> allTables = tq.execute();
            if (allTables != null) {
                for (CfgStatTable t : allTables) {
                    if (t == null || t.getStatDayDBIDs() == null || !t.getStatDayDBIDs().contains(dbid)) continue;
                    List<Integer> kept = new ArrayList<>();
                    for (Integer id : t.getStatDayDBIDs()) {
                        if (id != null && id != dbid) kept.add(id);
                    }
                    t.setStatDayDBIDs(kept);
                    t.save();
                    detached.add(safe(t.getName()));
                }
            }

            // Step 2: Permanently delete the raw CfgStatDay object
            target.delete();

            auditService.recordWithOperator(
                    notBlank(actor) ? actor : auditService.currentUsername(),
                    "DELETE",
                    "GenesysHoliday",
                    "CfgStatDay",
                    dayName,
                    "",
                    "Statistical Days",
                    String.format("Stat Day 원본 삭제: %s (DBID=%d, 선해제 테이블 %d개: %s)",
                            dayName, dbid, detached.size(), String.join(", ", detached)),
                    null);

            StatDayDeleteResponse resp = new StatDayDeleteResponse();
            resp.ok = true;
            resp.dbid = dbid;
            resp.name = dayName;
            resp.detachedTables = detached;
            resp.message = detached.isEmpty()
                    ? "Stat Day 원본 삭제 완료"
                    : ("테이블 " + detached.size() + "개 숏컷 해제 후 Stat Day 원본 삭제 완료");
            return resp;
        }
    }

    // ==================== Past CfgStatDay Cleanup (Manual + Optional Daily Auto) ====================

    public CleanupConfigDto getCleanupConfig() {
        CleanupConfigDto dto = new CleanupConfigDto();
        try {
            List<String> rows = jdbc.query(
                    "SELECT setting_value::text FROM portal_settings WHERE setting_key = ?",
                    (rs, rn) -> rs.getString(1),
                    CLEANUP_SETTINGS_KEY);
            if (!rows.isEmpty() && notBlank(rows.get(0))) {
                Map<String, Object> map = mapper.readValue(rows.get(0), new TypeReference<Map<String, Object>>() {});
                dto.enabled = Boolean.TRUE.equals(map.get("enabled"));
                Object rd = map.get("retentionDays");
                if (rd instanceof Number) {
                    int n = ((Number) rd).intValue();
                    dto.retentionDays = Math.max(1, Math.min(3650, n));
                }
                dto.lastRunAt = safe(asString(map.get("lastRunAt")));
                dto.lastRunStatus = safe(asString(map.get("lastRunStatus")));
                Object ld = map.get("lastDeletedCount");
                if (ld instanceof Number) dto.lastDeletedCount = ((Number) ld).intValue();
                dto.lastMessage = safe(asString(map.get("lastMessage")));
            }
        } catch (Exception ex) {
            log.warn("Failed to read {}: {}", CLEANUP_SETTINGS_KEY, ex.getMessage());
        }
        return dto;
    }

    public CleanupConfigDto saveCleanupConfig(CleanupConfigDto incoming, String actor) {
        CleanupConfigDto cur = getCleanupConfig();
        cur.enabled = incoming != null && incoming.enabled;
        int days = (incoming != null && incoming.retentionDays > 0) ? incoming.retentionDays : cur.retentionDays;
        if (days < 1 || days > 3650) {
            throw new IllegalArgumentException("보관 일수(retentionDays)는 1~3650일 범위여야 합니다.");
        }
        cur.retentionDays = days;
        persistCleanupConfig(cur, actor);

        auditService.recordWithOperator(
                notBlank(actor) ? actor : auditService.currentUsername(),
                "UPDATE",
                "GenesysHoliday",
                "CleanupConfig",
                CLEANUP_SETTINGS_KEY,
                "",
                "",
                String.format("과거 StatDay 자동정리 설정: %s · %d일 경과 시 삭제", cur.enabled ? "자동 ON" : "수동(OFF)", cur.retentionDays),
                null);
        return cur;
    }

    private void persistCleanupConfig(CleanupConfigDto cfg, String actor) {
        try {
            Map<String, Object> map = new LinkedHashMap<>();
            map.put("enabled", cfg.enabled);
            map.put("retentionDays", cfg.retentionDays);
            map.put("lastRunAt", safe(cfg.lastRunAt));
            map.put("lastRunStatus", safe(cfg.lastRunStatus));
            map.put("lastDeletedCount", cfg.lastDeletedCount);
            map.put("lastMessage", safe(cfg.lastMessage));
            String json = mapper.writeValueAsString(map);
            jdbc.update(
                    "INSERT INTO portal_settings (setting_key, setting_value, updated_by, updated_at) "
                            + "VALUES (?, ?::jsonb, ?, NOW()) "
                            + "ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value, updated_by = EXCLUDED.updated_by, updated_at = NOW()",
                    CLEANUP_SETTINGS_KEY, json, notBlank(actor) ? actor : "system");
        } catch (Exception ex) {
            log.error("Failed to save {}: {}", CLEANUP_SETTINGS_KEY, ex.getMessage());
            throw new IllegalStateException("정리 설정 저장 실패: " + ex.getMessage(), ex);
        }
    }

    /**
     * Daily 03:30 KST automatic cleanup of expired CfgStatDay objects (ONLY when explicitly enabled).
     */
    @Scheduled(cron = "0 30 3 * * *", zone = "Asia/Seoul")
    public void scheduledPastDayCleanup() {
        CleanupConfigDto cfg = getCleanupConfig();
        if (!cfg.enabled) {
            return;
        }
        try {
            CleanupExecuteResponse res = executeCleanup(cfg.retentionDays, false, "scheduler");
            log.info("Scheduled Genesys StatDay cleanup finished: deleted={}, detachedTables={}, failed={}",
                    res.deletedDayCount, res.detachedTableCount, res.failedCount);
        } catch (Exception ex) {
            log.error("Scheduled Genesys StatDay cleanup error: {}", ex.getMessage());
            cfg.lastRunAt = Instant.now().toString();
            cfg.lastRunStatus = "FAILED";
            cfg.lastMessage = ex.getMessage();
            try { persistCleanupConfig(cfg, "scheduler"); } catch (Exception ignored) {}
        }
    }

    public CleanupExecuteResponse executeCleanup(Integer olderThanDaysReq, boolean dryRun, String actor) throws Exception {
        CleanupConfigDto cfg = getCleanupConfig();
        int days = (olderThanDaysReq != null && olderThanDaysReq > 0) ? olderThanDaysReq : cfg.retentionDays;
        if (days < 1 || days > 3650) {
            throw new IllegalArgumentException("보관 일수(olderThanDays)는 1~3650일 범위여야 합니다.");
        }

        LocalDate cutoff = LocalDate.now(ZONE_KST).minusDays(days);
        String cutoffYmd = cutoff.format(FMT_YMD);

        CleanupExecuteResponse resp = new CleanupExecuteResponse();
        resp.dryRun = dryRun;
        resp.olderThanDays = days;
        resp.cutoffDate = cutoff.format(FMT_ISO);

        synchronized (writeLock) {
            IConfService svc = sessionManager.ensureConnected();
            int tenantDbid = sessionManager.getTenantDbid();

            CfgStatDayQuery dq = new CfgStatDayQuery(svc);
            dq.setTenantDbid(tenantDbid);
            Collection<CfgStatDay> allDays = dq.execute();

            Map<Integer, CfgStatDay> targetDays = new LinkedHashMap<>();
            Map<Integer, CleanupCandidateDto> candidateMap = new LinkedHashMap<>();
            if (allDays != null) {
                for (CfgStatDay d : allDays) {
                    if (d == null || d.getDBID() == null) continue;
                    String ymd = extractYmd(d);
                    if (ymd == null || ymd.compareTo(cutoffYmd) >= 0) continue;
                    targetDays.put(d.getDBID(), d);
                    CleanupCandidateDto c = new CleanupCandidateDto();
                    c.dbid = d.getDBID();
                    c.name = safe(d.getName());
                    c.date = ymd;
                    c.formattedDate = formatYmd(ymd);
                    candidateMap.put(d.getDBID(), c);
                }
            }

            CfgStatTableQuery tq = new CfgStatTableQuery(svc);
            tq.setTenantDbid(tenantDbid);
            Collection<CfgStatTable> allTables = tq.execute();

            List<CfgStatTable> affectedTables = new ArrayList<>();
            if (allTables != null) {
                for (CfgStatTable t : allTables) {
                    if (t == null || t.getStatDayDBIDs() == null) continue;
                    boolean hit = false;
                    for (Integer did : t.getStatDayDBIDs()) {
                        CleanupCandidateDto cand = candidateMap.get(did);
                        if (cand != null) {
                            cand.linkedTables.add(safe(t.getName()));
                            hit = true;
                        }
                    }
                    if (hit) {
                        affectedTables.add(t);
                    }
                }
            }

            resp.candidates.addAll(candidateMap.values());
            resp.candidates.sort(Comparator.comparing((CleanupCandidateDto c) -> c.date));
            resp.candidateCount = resp.candidates.size();

            if (dryRun || targetDays.isEmpty()) {
                return resp;
            }

            // Step 1: Detach DBIDs from every referencing CfgStatTable FIRST (required by Genesys CME)
            Set<Integer> stillReferenced = new HashSet<>();
            for (CfgStatTable t : affectedTables) {
                try {
                    List<Integer> kept = new ArrayList<>();
                    for (Integer did : t.getStatDayDBIDs()) {
                        if (!targetDays.containsKey(did)) {
                            kept.add(did);
                        }
                    }
                    t.setStatDayDBIDs(kept);
                    t.save();
                    resp.detachedTableCount++;
                } catch (Exception ex) {
                    resp.failedCount++;
                    resp.errors.add("CfgStatTable '" + safe(t.getName()) + "' 숏컷 해제 실패: " + ex.getMessage());
                    if (t.getStatDayDBIDs() != null) {
                        for (Integer did : t.getStatDayDBIDs()) {
                            if (targetDays.containsKey(did)) stillReferenced.add(did);
                        }
                    }
                }
            }

            // Step 2: Delete detached CfgStatDay objects
            for (Map.Entry<Integer, CfgStatDay> e : targetDays.entrySet()) {
                if (stillReferenced.contains(e.getKey())) {
                    resp.failedCount++;
                    resp.errors.add("CfgStatDay '" + safe(e.getValue().getName()) + "' 테이블 참조 해제가 실패하여 삭제 보류");
                    continue;
                }
                try {
                    e.getValue().delete();
                    resp.deletedDayCount++;
                } catch (Exception ex) {
                    resp.failedCount++;
                    resp.errors.add("CfgStatDay '" + safe(e.getValue().getName()) + "' 삭제 실패: " + ex.getMessage());
                }
            }

            cfg.lastRunAt = Instant.now().toString();
            cfg.lastRunStatus = resp.failedCount == 0 ? "OK" : "PARTIAL";
            cfg.lastDeletedCount = resp.deletedDayCount;
            cfg.lastMessage = String.format("기준 %s 이전 · 테이블 해제 %d · 삭제 %d · 실패 %d",
                    resp.cutoffDate, resp.detachedTableCount, resp.deletedDayCount, resp.failedCount);
            persistCleanupConfig(cfg, actor);

            auditService.recordWithOperator(
                    notBlank(actor) ? actor : auditService.currentUsername(),
                    "DELETE",
                    "GenesysHoliday",
                    "CfgStatDay",
                    "< " + resp.cutoffDate,
                    "",
                    "Statistical Days",
                    cfg.lastMessage,
                    null);
        }

        return resp;
    }

    // ==================== PSDK Helper Methods ====================

    private Integer resolveRootFolderDbid(IConfService svc, CfgObjectType type, String preferredName, int fallbackDbid) {
        try {
            CfgFolderQuery fq = new CfgFolderQuery(svc);
            fq.setType(type.ordinal());
            Collection<CfgFolder> folders = fq.execute();
            if (folders != null) {
                CfgFolder smallest = null;
                for (CfgFolder f : folders) {
                    if (f == null || f.getDBID() == null) continue;
                    if (preferredName != null && preferredName.equalsIgnoreCase(safe(f.getName()).trim())) {
                        return f.getDBID();
                    }
                    if (smallest == null || f.getDBID() < smallest.getDBID()) {
                        smallest = f;
                    }
                }
                if (smallest != null) return smallest.getDBID();
            }
        } catch (Exception ex) {
            log.debug("Fallback folder DBID {} for type {}: {}", fallbackDbid, type, ex.getMessage());
        }
        return fallbackDbid;
    }

    private CfgStatDay findOrCreateStatDay(
            IConfService svc,
            int tenantDbid,
            Integer folderDbid,
            String ymd,
            String desc,
            Map<Integer, CfgStatDay> daysByDbid,
            Map<String, List<CfgStatDay>> daysByYmd,
            Set<String> existingDayNamesLower) throws Exception {

        List<CfgStatDay> existing = daysByYmd.get(ymd);
        if (existing != null && !existing.isEmpty()) {
            // Prefer enabled Studio-managed or matching date object
            CfgStatDay best = null;
            for (CfgStatDay d : existing) {
                if (d.getState() == CfgObjectState.CFGEnabled && isStudioManaged(d)) {
                    best = d;
                    break;
                }
            }
            if (best == null) {
                for (CfgStatDay d : existing) {
                    if (d.getState() == CfgObjectState.CFGEnabled) {
                        best = d;
                        break;
                    }
                }
            }
            if (best == null) best = existing.get(0);

            boolean dirty = false;
            if (best.getState() != CfgObjectState.CFGEnabled) {
                best.setState(CfgObjectState.CFGEnabled);
                dirty = true;
            }
            if (notBlank(desc)) {
                String curName = safe(best.getName()).trim();
                String curUpper = curName.toUpperCase(Locale.ROOT);
                boolean canAutoRename = isStudioManaged(best)
                        || curUpper.equals("SD_" + ymd)
                        || curUpper.startsWith("SD_" + ymd + "_")
                        || curName.startsWith(ymd + "_");
                if (canAutoRename) {
                    Set<String> others = new HashSet<>(existingDayNamesLower);
                    others.remove(curName.toLowerCase(Locale.ROOT));
                    String desiredName = buildUniqueStatDayName(ymd, desc, others);
                    if (!desiredName.equals(curName)) {
                        existingDayNamesLower.remove(curName.toLowerCase(Locale.ROOT));
                        best.setName(desiredName);
                        existingDayNamesLower.add(desiredName.toLowerCase(Locale.ROOT));
                        dirty = true;
                    }
                }
                if (!desc.equals(extractDesc(best, ymd))) {
                    applyStudioUserProps(best, desc);
                    dirty = true;
                }
            }
            if (dirty) {
                best.save();
            }
            return best;
        }

        // Create new CfgStatDay matching verified CME SpecialDay fields
        int yyyy = Integer.parseInt(ymd.substring(0, 4));
        int mm = Integer.parseInt(ymd.substring(4, 6));
        int dd = Integer.parseInt(ymd.substring(6, 8));
        Calendar cal = Calendar.getInstance(TZ_KST);
        cal.clear();
        cal.set(yyyy, mm - 1, dd, 0, 0, 0);

        String dayName = buildUniqueStatDayName(ymd, desc, existingDayNamesLower);

        CfgStatDay day = new CfgStatDay(svc);
        day.setTenantDBID(tenantDbid);
        if (folderDbid != null && folderDbid > 0) {
            day.setFolderId(folderDbid);
        }
        day.setName(dayName);
        day.setType(CfgStatDayType.CFGSDTDefault);
        day.setState(CfgObjectState.CFGEnabled); // CRITICAL: Must be CFGEnabled for URS IsSpecialDayEx
        day.setIsDayOfWeek(CfgFlag.CFGFalse);
        day.setDate(cal);
        day.setDay(cal.get(Calendar.DAY_OF_WEEK));
        day.setStartTime(0);     // 00:00
        day.setEndTime(1439);    // 23:59
        day.setMinValue(0);
        day.setMaxValue(100);
        day.setTargetValue(50);
        day.setIntervalLength(15);
        day.setUseFlatRate(CfgFlag.CFGTrue);
        day.setFlatRate(0);
        applyStudioUserProps(day, desc);
        day.save();

        // Reload if PSDK did not immediately populate DBID on new object
        if (day.getDBID() == null) {
            CfgStatDayQuery reload = new CfgStatDayQuery(svc);
            reload.setTenantDbid(tenantDbid);
            reload.setName(dayName);
            CfgStatDay loaded = reload.executeSingleResult();
            if (loaded != null) {
                day = loaded;
            }
        }
        if (day.getDBID() != null) {
            daysByDbid.put(day.getDBID(), day);
        }
        existingDayNamesLower.add(dayName.toLowerCase(Locale.ROOT));
        daysByYmd.computeIfAbsent(ymd, k -> new ArrayList<>()).add(day);
        return day;
    }

    private CfgStatTable createSpecialDayTable(
            IConfService svc,
            int tenantDbid,
            Integer folderDbid,
            String tableName,
            int firstStatDayDbid) throws Exception {

        CfgStatTable table = new CfgStatTable(svc);
        table.setTenantDBID(tenantDbid);
        if (folderDbid != null && folderDbid > 0) {
            table.setFolderId(folderDbid);
        }
        table.setName(tableName);
        table.setType(CfgStatTableType.CFGSpecialDayTable);
        table.setState(CfgObjectState.CFGEnabled);
        table.setWaitThreshold(0);
        table.setUseFlatRate(CfgFlag.CFGTrue);
        table.setFlatRate(0);
        table.setStatDayDBIDs(new ArrayList<>(Collections.singletonList(firstStatDayDbid)));
        table.save();

        if (table.getDBID() == null) {
            CfgStatTableQuery reload = new CfgStatTableQuery(svc);
            reload.setTenantDbid(tenantDbid);
            reload.setName(tableName);
            CfgStatTable loaded = reload.executeSingleResult();
            if (loaded != null) return loaded;
        }
        return table;
    }

    private static StatDayEntryDto toStatDayDto(CfgStatDay d) {
        if (d.getIsDayOfWeek() == CfgFlag.CFGTrue) return null;
        String ymd = extractYmd(d);
        if (ymd == null) return null;
        StatDayEntryDto dto = new StatDayEntryDto();
        dto.dbid = d.getDBID() != null ? d.getDBID() : 0;
        dto.name = safe(d.getName());
        dto.date = ymd;
        dto.formattedDate = formatYmd(ymd);
        dto.desc = extractDesc(d, ymd);
        dto.state = d.getState() != null ? d.getState().toString() : "";
        dto.startTime = d.getStartTime() != null ? d.getStartTime() : 0;
        dto.endTime = d.getEndTime() != null ? d.getEndTime() : 1439;
        dto.isDayOfWeek = false;
        return dto;
    }

    private static String extractYmd(CfgStatDay d) {
        if (d == null || d.getIsDayOfWeek() == CfgFlag.CFGTrue) return null;
        Calendar cal = d.getDate();
        if (cal == null) return null;
        SimpleDateFormat sdf = new SimpleDateFormat("yyyyMMdd");
        sdf.setTimeZone(TZ_KST);
        return sdf.format(cal.getTime());
    }

    private static boolean isStudioManaged(CfgStatDay d) {
        try {
            KeyValueCollection up = d.getUserProperties();
            if (up == null) return false;
            KeyValueCollection sec = up.getList(UP_SECTION);
            if (sec == null) return false;
            KeyValuePair p = sec.getPair("managed");
            return p != null && "true".equalsIgnoreCase(String.valueOf(p.getValue()));
        } catch (Exception ignored) {
            return false;
        }
    }

    private static String extractDesc(CfgStatDay d, String ymd) {
        try {
            KeyValueCollection up = d.getUserProperties();
            if (up != null) {
                KeyValueCollection sec = up.getList(UP_SECTION);
                if (sec != null) {
                    KeyValuePair p = sec.getPair("desc");
                    if (p != null && p.getValue() != null) {
                        String v = String.valueOf(p.getValue()).trim();
                        if (!v.isEmpty()) return v;
                    }
                }
            }
        } catch (Exception ignored) {}

        String name = safe(d.getName()).trim();
        if (name.isEmpty()) return "";
        if (name.startsWith(ymd + "_")) return name.substring(ymd.length() + 1).trim();
        String up = name.toUpperCase(Locale.ROOT);
        if (up.startsWith("SD_" + ymd + "_")) return name.substring(("SD_" + ymd + "_").length()).trim();
        if (up.startsWith("HOLIDAY_" + ymd + "_")) {
            return name.substring(("HOLIDAY_" + ymd + "_").length()).trim();
        }
        if (name.equalsIgnoreCase("SD_" + ymd) || name.equalsIgnoreCase("HOLIDAY_" + ymd)) return "";
        return name;
    }

    private static void applyStudioUserProps(CfgStatDay day, String desc) {
        KeyValueCollection root = day.getUserProperties();
        if (root == null) root = new KeyValueCollection();
        KeyValueCollection sec = root.getList(UP_SECTION);
        if (sec == null) {
            sec = new KeyValueCollection();
        } else {
            root.remove(UP_SECTION);
        }
        sec.remove("managed");
        sec.addPair(new KeyValuePair("managed", "true"));
        sec.remove("desc");
        if (notBlank(desc)) {
            sec.addPair(new KeyValuePair("desc", truncateEucKr(desc.trim(), 120)));
        }
        root.addList(UP_SECTION, sec);
        day.setUserProperties(root);
    }

    private static String buildUniqueStatDayName(String ymd, String desc, Set<String> existingLower) {
        String cleanDesc = safe(desc).trim().replaceAll("[\\\\/:*?\"<>|\\r\\n\\t]+", " ").replaceAll("\\s+", "_");
        String base = cleanDesc.isEmpty()
                ? ("SD_" + ymd)
                : truncateEucKr("SD_" + ymd + "_" + cleanDesc, 56);
        String cand = base;
        int seq = 2;
        while (existingLower.contains(cand.toLowerCase(Locale.ROOT))) {
            cand = truncateEucKr(base, 50) + "_" + seq++;
        }
        return cand;
    }

    private static String truncateEucKr(String text, int maxBytes) {
        if (text == null || text.isEmpty()) return "";
        byte[] all = text.getBytes(EUC_KR);
        if (all.length <= maxBytes) return text;
        StringBuilder sb = new StringBuilder();
        int used = 0;
        for (int i = 0; i < text.length(); i++) {
            String ch = text.substring(i, i + 1);
            int blen = ch.getBytes(EUC_KR).length;
            if (used + blen > maxBytes) break;
            sb.append(ch);
            used += blen;
        }
        return sb.toString();
    }

    private static List<GenesysHolidaySyncItemRequest> normalizeSyncItems(GenesysHolidaySyncRequest req) {
        List<GenesysHolidaySyncItemRequest> out = new ArrayList<>();
        if (req == null) return out;
        if (req.items != null && !req.items.isEmpty()) {
            out.addAll(req.items);
        } else if (notBlank(req.date)) {
            GenesysHolidaySyncItemRequest single = new GenesysHolidaySyncItemRequest();
            single.date = req.date;
            single.name = req.name;
            single.enabledStatTables = req.enabledStatTables;
            single.disabledStatTables = req.disabledStatTables;
            single.autoCreateMissingTables = req.autoCreateMissingTables;
            out.add(single);
        }
        return out;
    }

    private static String normalizeYmd(String raw) {
        String digits = safe(raw).replaceAll("[^0-9]", "");
        if (!RX_YMD.matcher(digits).matches()) {
            throw new IllegalArgumentException("날짜는 YYYYMMDD 또는 YYYY-MM-DD 형식이어야 합니다: " + raw);
        }
        LocalDate.parse(digits, FMT_YMD);
        return digits;
    }

    private static String formatYmd(String ymd) {
        if (ymd == null || ymd.length() != 8) return safe(ymd);
        return ymd.substring(0, 4) + "-" + ymd.substring(4, 6) + "-" + ymd.substring(6, 8);
    }

    private static List<String> cleanTableNames(List<String> raw) {
        List<String> out = new ArrayList<>();
        if (raw == null) return out;
        Set<String> seen = new HashSet<>();
        for (String s : raw) {
            if (!notBlank(s)) continue;
            String trimmed = s.trim();
            if (seen.add(trimmed.toLowerCase(Locale.ROOT))) {
                out.add(trimmed);
            }
        }
        return out;
    }

    private static boolean notBlank(String s) { return s != null && !s.trim().isEmpty(); }
    private static String safe(String s) { return s == null ? "" : s; }
    private static String asString(Object o) { return o == null ? "" : String.valueOf(o); }
}
