package com.gcti.portal.ccp.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.genesyslab.platform.applicationblocks.com.objects.CfgAgentGroup;
import com.genesyslab.platform.applicationblocks.com.objects.CfgDN;
import com.genesyslab.platform.applicationblocks.com.objects.CfgPerson;
import com.genesyslab.platform.configuration.protocol.types.CfgDNType;
import com.gcti.portal.ccp.config.CcpProperties;
import com.gcti.portal.ccp.dto.CcpDtos.CcpMappingOverrideDto;
import com.gcti.portal.ccp.dto.CcpDtos.CenterMappingDto;
import com.gcti.portal.dto.DialPlanDtos.CustomerDto;
import com.gcti.portal.dto.DialPlanDtos.DialPlanCenterDto;
import com.gcti.portal.dto.DialPlanDtos.DialPlanDatabaseDto;
import com.gcti.portal.dto.DialPlanDtos.DialPlanLineDto;
import com.gcti.portal.psdk.CmCatalogSnapshotLoader;
import com.gcti.portal.psdk.CmCatalogSnapshotLoader.LoadedCatalog;
import com.gcti.portal.psdk.CustomerCatalogService;
import com.gcti.portal.service.ApProvisionService;
import com.gcti.portal.service.AuditService;
import com.gcti.portal.service.DialPlanService;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.atomic.AtomicReference;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class CcpTopologyService {

    private static final Logger log = LoggerFactory.getLogger(CcpTopologyService.class);
    private static final String OVERRIDE_KEY = "ccp.mapping.overrides";
    private static final Pattern RX_DN5 = Pattern.compile("\\b(\\d{5})\\b");

    public static class AgentIdentity {
        public String employeeId = "";
        public String name = "";
        public List<String> groups = new ArrayList<>();
    }

    public static class CenterTopology {
        public CenterMappingDto mapping = new CenterMappingDto();
        public List<AgentIdentity> agents = new ArrayList<>();
        public Map<String, AgentIdentity> agentsByEmpId = new LinkedHashMap<>();
        public Map<String, String> queueLabels = new LinkedHashMap<>();
    }

    public static class TopologySnapshot {
        public long builtAtMs;
        public String switchName = "TServerAlcatel";
        public Map<String, CenterTopology> centersByName = new LinkedHashMap<>();
        public List<CenterTopology> orderedCenters = new ArrayList<>();
    }

    private final CcpProperties props;
    private final CmCatalogSnapshotLoader catalogLoader;
    private final CustomerCatalogService customerCatalog;
    private final DialPlanService dialPlanService;
    private final ApProvisionService apProvisionService;
    private final JdbcTemplate jdbc;
    private final AuditService auditService;
    private final ObjectMapper mapper = new ObjectMapper();
    private final AtomicReference<TopologySnapshot> currentSnapshot = new AtomicReference<>(new TopologySnapshot());

    public CcpTopologyService(
            CcpProperties props,
            CmCatalogSnapshotLoader catalogLoader,
            CustomerCatalogService customerCatalog,
            DialPlanService dialPlanService,
            ApProvisionService apProvisionService,
            JdbcTemplate jdbc,
            AuditService auditService) {
        this.props = props;
        this.catalogLoader = catalogLoader;
        this.customerCatalog = customerCatalog;
        this.dialPlanService = dialPlanService;
        this.apProvisionService = apProvisionService;
        this.jdbc = jdbc;
        this.auditService = auditService;
    }

    public void syncApUrlsInSnapshot() {
        TopologySnapshot snap = currentSnapshot.get();
        if (snap == null || snap.orderedCenters == null) return;
        Map<String, String> apByKey = apProvisionService.resolveBrowserApUrlsByCustomer();
        for (CenterTopology ct : snap.orderedCenters) {
            if (ct == null || ct.mapping == null || isBlank(ct.mapping.customerName)) continue;
            String key = ct.mapping.customerName.trim().toLowerCase(Locale.ROOT);
            ct.mapping.apUrl = apByKey.getOrDefault(key, "");
        }
    }

    public TopologySnapshot getSnapshot() {
        return currentSnapshot.get();
    }

    public List<CenterMappingDto> listMappings() {
        List<CenterMappingDto> list = new ArrayList<>();
        for (CenterTopology ct : currentSnapshot.get().orderedCenters) {
            list.add(ct.mapping);
        }
        return list;
    }

    public Map<String, CcpMappingOverrideDto> loadOverrides() {
        List<String> rows = jdbc.query(
                "SELECT setting_value::text FROM portal_settings WHERE setting_key = ?",
                (rs, rn) -> rs.getString(1), OVERRIDE_KEY);
        if (rows.isEmpty()) return new LinkedHashMap<>();
        try {
            Map<String, CcpMappingOverrideDto> map = mapper.readValue(
                    rows.get(0), new TypeReference<LinkedHashMap<String, CcpMappingOverrideDto>>() {});
            return map != null ? map : new LinkedHashMap<>();
        } catch (Exception ex) {
            return new LinkedHashMap<>();
        }
    }

    @Transactional
    public List<CenterMappingDto> saveOverride(CcpMappingOverrideDto ov) {
        if (ov == null || isBlank(ov.customerName)) {
            throw new IllegalArgumentException("고객사명을 입력하세요.");
        }
        String cname = ov.customerName.trim();
        Map<String, CcpMappingOverrideDto> all = loadOverrides();
        all.put(cname, ov);
        try {
            String json = mapper.writeValueAsString(all);
            String user = auditService.currentUsername();
            jdbc.update(
                "INSERT INTO portal_settings (setting_key, setting_value, updated_by, updated_at) "
                + "VALUES (?, ?::jsonb, ?, NOW()) "
                + "ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value, updated_by = EXCLUDED.updated_by, updated_at = NOW()",
                OVERRIDE_KEY, json, user);
            auditService.recordSimple("UPDATE", "CCP", "TopologyOverride", cname, cname, "", "CCP 센터 감시 대상 매핑 오버라이드");
        } catch (Exception ex) {
            throw new IllegalStateException("매핑 오버라이드 저장 실패: " + ex.getMessage(), ex);
        }
        refreshTopology();
        return listMappings();
    }

    public TopologySnapshot refreshTopology() {
        TopologySnapshot snap = new TopologySnapshot();
        snap.builtAtMs = System.currentTimeMillis();

        List<CustomerDto> customers = customerCatalog.loadAllDtos();
        DialPlanDatabaseDto dpDb = dialPlanService.loadDatabase();
        Map<String, CcpMappingOverrideDto> overrides = loadOverrides();

        LoadedCatalog cat = null;
        try {
            cat = catalogLoader.load(false, true);
        } catch (Exception ex) {
            log.warn("Config Catalog load failed during CCP topology refresh (fallback to DialPlan only): {}", ex.getMessage());
        }

        String swName = "TServerAlcatel";
        if (cat != null && !cat.switchNamesByDbid.isEmpty()) {
            String resolved = cat.switchNamesByDbid.values().iterator().next();
            if (!isBlank(resolved)) swName = resolved;
        }
        snap.switchName = swName;

        // Index DialPlan centers by cmCustomerName and by normalized project
        Map<String, DialPlanCenterDto> dpByCust = new LinkedHashMap<>();
        if (dpDb != null && dpDb.centers != null) {
            for (DialPlanCenterDto dc : dpDb.centers) {
                if (dc == null) continue;
                String key = !isBlank(dc.cmCustomerName) ? dc.cmCustomerName.trim() : dc.project.trim();
                if (!isBlank(key) && !dpByCust.containsKey(key)) {
                    dpByCust.put(key, dc);
                }
            }
        }

        // Index Config objects by inferred customer
        Map<String, List<CfgAgentGroup>> agsByCust = new HashMap<>();
        Map<String, CfgAgentGroup> agByName = new HashMap<>();
        Map<String, CfgDN> rpByNumber = new HashMap<>();
        Map<String, CfgDN> vqByNumber = new HashMap<>();
        Map<String, List<CfgDN>> rpByCust = new HashMap<>();
        Map<String, List<CfgDN>> vqByCust = new HashMap<>();
        Map<String, List<CfgPerson>> personsByCust = new HashMap<>();

        if (cat != null) {
            for (CfgAgentGroup ag : cat.agentGroups) {
                String gname = ag.getGroupInfo() != null ? safe(ag.getGroupInfo().getName()) : "";
                if (!isBlank(gname)) agByName.put(gname, ag);
                String cust = cat.inferCustomer(ag.getFolderId(), gname);
                if (isBlank(cust)) cust = matchCustomerByPrefix(gname, customers);
                if (!isBlank(cust)) {
                    agsByCust.computeIfAbsent(cust, k -> new ArrayList<>()).add(ag);
                }
            }
            for (CfgDN dn : cat.dns) {
                if (dn.getType() == CfgDNType.CFGRoutingPoint || dn.getType() == CfgDNType.CFGExtRoutingPoint) {
                    String num = safe(dn.getNumber());
                    if (!isBlank(num)) rpByNumber.put(num, dn);
                    String cust = cat.inferCustomer(dn.getFolderId(), safe(dn.getName()));
                    if (!isBlank(cust)) rpByCust.computeIfAbsent(cust, k -> new ArrayList<>()).add(dn);
                } else if (dn.getType() == CfgDNType.CFGVirtACDQueue || dn.getType() == CfgDNType.CFGACDQueue) {
                    String num = safe(dn.getNumber());
                    if (!isBlank(num)) vqByNumber.put(num, dn);
                    String cust = cat.inferCustomer(dn.getFolderId(), safe(dn.getName()));
                    if (!isBlank(cust)) vqByCust.computeIfAbsent(cust, k -> new ArrayList<>()).add(dn);
                }
            }
            for (CfgPerson p : cat.persons) {
                String cust = cat.inferCustomer(p.getFolderId(), null);
                if (!isBlank(cust)) {
                    personsByCust.computeIfAbsent(cust, k -> new ArrayList<>()).add(p);
                }
            }
        }

        // Canonical center names
        Set<String> allCustNames = new LinkedHashSet<>();
        for (CustomerDto c : customers) {
            if (!isBlank(c.name)) allCustNames.add(c.name.trim());
        }
        for (Map.Entry<String, DialPlanCenterDto> e : dpByCust.entrySet()) {
            if (!"closed".equalsIgnoreCase(e.getValue().status)) {
                allCustNames.add(e.getKey());
            }
        }
        allCustNames.addAll(overrides.keySet());

        Map<String, String> resolvedApByKey = apProvisionService.resolveBrowserApUrlsByCustomer();
        for (String cname : allCustNames) {
            CcpMappingOverrideDto ov = overrides.get(cname);
            if (ov != null && Boolean.TRUE.equals(ov.excluded)) continue;
            if (props.getMetrics().isExcludeTestCenters() && isTestCenter(cname) && ov == null) continue;

            DialPlanCenterDto dp = dpByCust.get(cname);
            if (dp != null && "closed".equalsIgnoreCase(dp.status) && ov == null) continue;

            CenterTopology ct = new CenterTopology();
            ct.mapping.customerName = cname;
            ct.mapping.location = dp != null ? safe(dp.location) : "";
            String resolvedAp = resolvedApByKey.getOrDefault(cname.toLowerCase(Locale.ROOT), "");
            ct.mapping.apUrl = !isBlank(resolvedAp) ? resolvedAp : (dp != null ? safe(dp.apUrl) : "");
            ct.mapping.overridden = (ov != null);

            // 1) AgentGroups & Agent Identities
            List<CfgAgentGroup> matchedAgs = new ArrayList<>(agsByCust.getOrDefault(cname, Collections.emptyList()));
            Set<String> agNames = new LinkedHashSet<>();
            if (ov != null && ov.agentGroups != null && !ov.agentGroups.isEmpty()) {
                agNames.addAll(ov.agentGroups);
            } else {
                for (CfgAgentGroup ag : matchedAgs) {
                    String gn = ag.getGroupInfo() != null ? safe(ag.getGroupInfo().getName()) : "";
                    if (!isBlank(gn)) agNames.add(gn);
                }
            }
            ct.mapping.agentGroups.addAll(agNames);

            if (ov != null && !isBlank(ov.primaryAgentGroup)) {
                ct.mapping.primaryAgentGroup = ov.primaryAgentGroup.trim();
            } else {
                ct.mapping.primaryAgentGroup = pickPrimaryAgentGroup(cname, matchedAgs);
            }

            // Build AgentIdentity map from resolved groups -> fallback customer folder persons
            Map<Integer, CfgPerson> personByDbid = cat != null ? cat.personByDbid : Collections.emptyMap();
            for (String gn : agNames) {
                CfgAgentGroup ag = agByName.get(gn);
                if (ag != null && ag.getAgentDBIDs() != null) {
                    for (Integer pid : ag.getAgentDBIDs()) {
                        CfgPerson p = personByDbid.get(pid);
                        addAgentIdentity(ct, p, gn);
                    }
                }
            }
            if (ct.agents.isEmpty()) {
                for (CfgPerson p : personsByCust.getOrDefault(cname, Collections.emptyList())) {
                    addAgentIdentity(ct, p, "");
                }
            }
            ct.agents.sort(Comparator.comparing(a -> a.employeeId));
            ct.mapping.configuredAgentCount = ct.agents.size();

            // 2) RoutePoints & VirtACDQueues (from Config folder + DialPlan lines cross-match)
            Set<String> rpObjs = new LinkedHashSet<>();
            Set<String> vqObjs = new LinkedHashSet<>();
            Set<String> primaryCalls = new LinkedHashSet<>();
            Set<String> dpInboundNumbers = new LinkedHashSet<>();
            Set<String> dpTransferNumbers = new LinkedHashSet<>();

            if (dp != null && dp.lines != null) {
                for (DialPlanLineDto ln : dp.lines) {
                    if (ln == null) continue;
                    extract5Digits(ln.inboundRsi, dpInboundNumbers);
                    extract5Digits(ln.agentTransferRsi, dpTransferNumbers);
                    extract5Digits(ln.agentPilot, dpTransferNumbers);
                    if (!isBlank(ln.agentQueue)) {
                        String qTrim = ln.agentQueue.trim();
                        if (vqByNumber.containsKey(qTrim)) {
                            String obj = qTrim + "@" + swName;
                            vqObjs.add(obj);
                            ct.queueLabels.putIfAbsent(obj, qTrim);
                        }
                    }
                }
            }

            if (ov != null && ((ov.routePoints != null && !ov.routePoints.isEmpty())
                    || (ov.virtQueues != null && !ov.virtQueues.isEmpty()))) {
                if (ov.routePoints != null) {
                    for (String r : ov.routePoints) {
                        String obj = ensureSwitchSuffix(r, swName);
                        if (!isBlank(obj)) rpObjs.add(obj);
                    }
                }
                if (ov.virtQueues != null) {
                    for (String v : ov.virtQueues) {
                        String obj = ensureSwitchSuffix(v, swName);
                        if (!isBlank(obj)) vqObjs.add(obj);
                    }
                }
                primaryCalls.addAll(rpObjs);
                if (primaryCalls.isEmpty()) primaryCalls.addAll(vqObjs);
            } else {
                for (CfgDN dn : rpByCust.getOrDefault(cname, Collections.emptyList())) {
                    String num = safe(dn.getNumber());
                    if (num.startsWith("399")) continue;
                    String obj = num + "@" + swName;
                    rpObjs.add(obj);
                    ct.queueLabels.putIfAbsent(obj, !isBlank(dn.getName()) ? safe(dn.getName()) : num);
                }
                for (String num : dpInboundNumbers) {
                    CfgDN dn = rpByNumber.get(num);
                    if (dn != null && !num.startsWith("399")) {
                        String obj = num + "@" + swName;
                        rpObjs.add(obj);
                        ct.queueLabels.putIfAbsent(obj, !isBlank(dn.getName()) ? safe(dn.getName()) : num);
                        primaryCalls.add(obj);
                    }
                }
                for (String num : dpTransferNumbers) {
                    CfgDN dn = rpByNumber.get(num);
                    if (dn != null && !num.startsWith("399")) {
                        String obj = num + "@" + swName;
                        rpObjs.add(obj);
                        ct.queueLabels.putIfAbsent(obj, !isBlank(dn.getName()) ? safe(dn.getName()) : num);
                    }
                }
                for (CfgDN dn : vqByCust.getOrDefault(cname, Collections.emptyList())) {
                    String num = safe(dn.getNumber());
                    String obj = num + "@" + swName;
                    vqObjs.add(obj);
                    ct.queueLabels.putIfAbsent(obj, num);
                }
                if (primaryCalls.isEmpty()) {
                    // Fallback: prefer inbound/non-callback RSIs or VQueues
                    for (String obj : rpObjs) {
                        String lbl = ct.queueLabels.getOrDefault(obj, obj);
                        if (!lbl.contains("콜백") && !lbl.contains("호전환")) primaryCalls.add(obj);
                    }
                    if (primaryCalls.isEmpty() && !rpObjs.isEmpty()) {
                        primaryCalls.addAll(rpObjs);
                    }
                    if (primaryCalls.isEmpty() && !vqObjs.isEmpty()) {
                        primaryCalls.addAll(vqObjs);
                    }
                }
            }

            ct.mapping.routePoints.addAll(rpObjs);
            ct.mapping.virtQueues.addAll(vqObjs);
            ct.mapping.primaryCallObjects.addAll(primaryCalls);
            ct.mapping.autoMatched = !ct.mapping.agentGroups.isEmpty() || !ct.mapping.routePoints.isEmpty() || !ct.mapping.virtQueues.isEmpty();

            if (ct.mapping.autoMatched || dp != null) {
                snap.centersByName.put(cname, ct);
                snap.orderedCenters.add(ct);
            }
        }

        snap.orderedCenters.sort(Comparator.comparing(c -> c.mapping.customerName));
        currentSnapshot.set(snap);
        log.info("CCP Topology built: {} centers mapped (Config loaded={})", snap.orderedCenters.size(), cat != null);
        return snap;
    }

    private static void addAgentIdentity(CenterTopology ct, CfgPerson p, String groupName) {
        if (p == null || isBlank(p.getEmployeeID())) return;
        String emp = p.getEmployeeID().trim();
        AgentIdentity ai = ct.agentsByEmpId.get(emp);
        if (ai == null) {
            ai = new AgentIdentity();
            ai.employeeId = emp;
            String ln = safe(p.getLastName()).trim();
            String fn = safe(p.getFirstName()).trim();
            String full = (ln + fn).trim();
            ai.name = full.isEmpty() ? emp : full;
            ct.agentsByEmpId.put(emp, ai);
            ct.agents.add(ai);
        }
        if (!isBlank(groupName) && !ai.groups.contains(groupName)) {
            ai.groups.add(groupName);
        }
    }

    private static String pickPrimaryAgentGroup(String customerName, List<CfgAgentGroup> groups) {
        if (groups == null || groups.isEmpty()) return "";
        String normCust = normalize(customerName);
        CfgAgentGroup best = null;
        int bestScore = Integer.MIN_VALUE;
        for (CfgAgentGroup ag : groups) {
            String gn = ag.getGroupInfo() != null ? safe(ag.getGroupInfo().getName()) : "";
            if (isBlank(gn)) continue;
            int members = ag.getAgentDBIDs() != null ? ag.getAgentDBIDs().size() : 0;
            int score = members * 10;
            if (normalize(gn).equals(normCust)) score += 500;
            if (gn.contains("전체")) score += 200;
            if (gn.contains("IB") || gn.contains("통합")) score += 100;
            if (members == 0) score -= 500;
            if (score > bestScore) {
                bestScore = score;
                best = ag;
            }
        }
        return best != null && best.getGroupInfo() != null ? safe(best.getGroupInfo().getName()) : "";
    }

    private static String matchCustomerByPrefix(String groupName, List<CustomerDto> customers) {
        if (isBlank(groupName)) return "";
        String ng = normalize(groupName);
        String best = "";
        int bestLen = 0;
        for (CustomerDto c : customers) {
            if (c == null || isBlank(c.name)) continue;
            String nc = normalize(c.name);
            if (nc.length() >= 2 && (ng.startsWith(nc) || ng.contains(nc)) && nc.length() > bestLen) {
                bestLen = nc.length();
                best = c.name.trim();
            }
        }
        return best;
    }

    private static void extract5Digits(String raw, Set<String> out) {
        if (isBlank(raw)) return;
        Matcher m = RX_DN5.matcher(raw);
        while (m.find()) {
            out.add(m.group(1));
        }
    }

    private static String ensureSwitchSuffix(String raw, String swName) {
        if (isBlank(raw)) return "";
        String t = raw.trim();
        return t.contains("@") ? t : (t + "@" + swName);
    }

    private static boolean isTestCenter(String name) {
        String u = safe(name).toUpperCase(Locale.ROOT);
        return u.contains("__TEST__") || u.contains("FTEST") || u.equals("TEST");
    }

    private static String normalize(String s) {
        return safe(s).toLowerCase(Locale.ROOT).replaceAll("[\\s_\\-]+", "");
    }

    private static String safe(String s) { return s == null ? "" : s; }
    private static boolean isBlank(String s) { return s == null || s.trim().isEmpty(); }
}
