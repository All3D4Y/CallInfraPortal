package com.gcti.portal.service;

import com.genesyslab.platform.applicationblocks.com.objects.CfgAgentGroup;
import com.genesyslab.platform.applicationblocks.com.objects.CfgAgentLogin;
import com.genesyslab.platform.applicationblocks.com.objects.CfgAgentLoginInfo;
import com.genesyslab.platform.applicationblocks.com.objects.CfgDN;
import com.genesyslab.platform.applicationblocks.com.objects.CfgDNGroup;
import com.genesyslab.platform.applicationblocks.com.objects.CfgDNInfo;
import com.genesyslab.platform.applicationblocks.com.objects.CfgFolder;
import com.genesyslab.platform.applicationblocks.com.objects.CfgPerson;
import com.genesyslab.platform.applicationblocks.com.objects.CfgPlace;
import com.genesyslab.platform.applicationblocks.com.objects.CfgPlaceGroup;
import com.genesyslab.platform.applicationblocks.com.objects.CfgScript;
import com.genesyslab.platform.configuration.protocol.types.CfgDNType;
import com.genesyslab.platform.configuration.protocol.types.CfgFlag;
import com.gcti.portal.dto.DialPlanDtos.DialPlanCenterDto;
import com.gcti.portal.dto.DialPlanDtos.DialPlanDatabaseDto;
import com.gcti.portal.dto.DialPlanDtos.DialPlanLineDto;
import com.gcti.portal.dto.DialPlanDtos.DvgPromptRowDto;
import com.gcti.portal.dto.DialPlanDtos.EntityMasterRowDto;
import com.gcti.portal.dto.DialPlanDtos.GpaBoardRowDto;
import com.gcti.portal.dto.DialPlanDtos.IpIvrChannelRowDto;
import com.gcti.portal.dto.DialPlanDtos.PbxHardwareRowDto;
import com.gcti.portal.dto.DialPlanDtos.PriTrunkRowDto;
import com.gcti.portal.dto.Phase3Dtos.CenterAuditIssueDto;
import com.gcti.portal.dto.Phase3Dtos.CenterAuditRequest;
import com.gcti.portal.dto.Phase3Dtos.CenterAuditResponse;
import com.gcti.portal.dto.Phase3Dtos.CenterAuditSummaryRowDto;
import com.gcti.portal.dto.Phase3Dtos.CenterPairRowDto;
import com.gcti.portal.dto.Phase3Dtos.LookupItemDto;
import com.gcti.portal.dto.Phase3Dtos.LookupRelationDto;
import com.gcti.portal.dto.Phase3Dtos.LookupSearchRequest;
import com.gcti.portal.dto.Phase3Dtos.LookupSearchResponse;
import com.gcti.portal.psdk.CmCatalogSnapshotLoader;
import com.gcti.portal.psdk.CmCatalogSnapshotLoader.LoadedCatalog;
import com.gcti.portal.psdk.CmFolderResolver;
import com.gcti.portal.psdk.CmFolderResolver.FolderIndex;
import com.gcti.portal.psdk.CustomerCatalogService;
import com.gcti.portal.psdk.CustomerCatalogService.CustomerRecord;
import com.gcti.portal.psdk.GenesysSessionManager;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import org.springframework.stereotype.Service;

@Service
public class LookupService {

    private final GenesysSessionManager sessionManager;
    private final CmFolderResolver folderResolver;
    private final CmCatalogSnapshotLoader catalogLoader;
    private final CustomerCatalogService customerCatalog;
    private final DialPlanService dialPlanService;

    public LookupService(
            GenesysSessionManager sessionManager,
            CmFolderResolver folderResolver,
            CmCatalogSnapshotLoader catalogLoader,
            CustomerCatalogService customerCatalog,
            DialPlanService dialPlanService) {
        this.sessionManager = sessionManager;
        this.folderResolver = folderResolver;
        this.catalogLoader = catalogLoader;
        this.customerCatalog = customerCatalog;
        this.dialPlanService = dialPlanService;
    }

    public LookupSearchResponse search(LookupSearchRequest req) throws Exception {
        long startNs = System.nanoTime();
        String query = safe(req.query);
        String custFilter = safe(req.customerName);
        if ("전체".equals(custFilter)) custFilter = "";
        String sourceMode = safe(req.sourceMode).isEmpty() ? "ALL" : safe(req.sourceMode).toUpperCase(Locale.ROOT);
        String catFilter = safe(req.category).isEmpty() ? "ALL" : safe(req.category);
        boolean exact = req.exactMatch;
        int limit = req.limit > 0 ? Math.min(req.limit, 5000) : 1500;

        LookupSearchResponse resp = new LookupSearchResponse();
        resp.query = query;
        resp.customerName = custFilter;

        boolean wantConfig = "ALL".equals(sourceMode) || "CONFIG".equals(sourceMode);
        boolean wantDialPlan = "ALL".equals(sourceMode) || "DIALPLAN".equals(sourceMode);

        List<LookupItemDto> allMatches = new ArrayList<>();

        if (wantConfig && !"DialPlan".equalsIgnoreCase(catFilter)) {
            LoadedCatalog cat = null;
            try {
                cat = catalogLoader.load(req.refresh, true);
                resp.fromCache = cat.fromCache;
                resp.totalLoaded += cat.totalObjectCount();
                resp.logs.add(String.format(Locale.ROOT,
                        "[Config 로드] DN %d, Place %d, Login %d, Person %d, Group %d, Script %d (%s)",
                        cat.dns.size(), cat.places.size(), cat.logins.size(), cat.persons.size(),
                        cat.placeGroups.size() + cat.agentGroups.size() + cat.dnGroups.size(),
                        cat.scripts.size(), cat.fromCache ? "캐시" : "실조회"));
                searchConfigCatalog(cat, query, custFilter, catFilter, exact, allMatches);
            } catch (Exception ex) {
                if ("CONFIG".equals(sourceMode)) {
                    throw ex;
                }
                resp.logs.add("[경고] Config Server 미연결/오류로 선번장 DB만 조회합니다: " + ex.getMessage());
            }
        }

        if (wantDialPlan && ("ALL".equalsIgnoreCase(catFilter) || "DialPlan".equalsIgnoreCase(catFilter))) {
            DialPlanDatabaseDto dpDb = dialPlanService.loadDatabase();
            int dpRows = searchDialPlanDatabase(dpDb, query, custFilter, exact, allMatches);
            resp.totalLoaded += dpRows;
            resp.logs.add(String.format(Locale.ROOT, "[선번장 DB 스캔] 총 %d건 대상 검색 완료", dpRows));
        }

        Map<String, Integer> counts = new LinkedHashMap<>();
        for (LookupItemDto item : allMatches) {
            String key = item.source + ":" + item.category;
            counts.put(key, counts.getOrDefault(key, 0) + 1);
        }
        resp.categoryCounts = counts;
        resp.totalMatched = allMatches.size();
        resp.items = allMatches.size() > limit ? new ArrayList<>(allMatches.subList(0, limit)) : allMatches;
        resp.elapsedSeconds = round2((System.nanoTime() - startNs) / 1_000_000_000.0);
        resp.logs.add(String.format(Locale.ROOT, "[검색 완료] 매칭 %d건 (반환 %d건, %.2f초)",
                resp.totalMatched, resp.items.size(), resp.elapsedSeconds));
        return resp;
    }

    private void searchConfigCatalog(
            LoadedCatalog cat, String query, String custFilter, String catFilter,
            boolean exact, List<LookupItemDto> out) {

        Set<String> acdNumbers = new HashSet<>();
        Set<String> loginCodes = new HashSet<>();
        for (CfgDN d : cat.dns) {
            if (d.getType() == CfgDNType.CFGACDPosition) acdNumbers.add(safe(d.getNumber()));
        }
        for (CfgAgentLogin al : cat.logins) {
            loginCodes.add(safe(al.getLoginCode()));
        }

        if (wantsCategory(catFilter, "DN")) {
            for (CfgDN dn : cat.dns) {
                String path = cat.resolveFolderDisplayPath(dn.getObjectPath(), dn.getFolderId());
                String cust = cat.inferCustomer(dn.getFolderId(), null);
                if (!matchesCustomer(custFilter, cust, path)) continue;

                String num = safe(dn.getNumber());
                String name = safe(dn.getName());
                String alias = safe(dn.getDNLoginID());
                String sw = cat.resolveSwitchName(dn.getSwitchDBID());
                String subType = CmCatalogSnapshotLoader.mapDnCategory(dn.getType());

                List<CfgPlace> places = dn.getDBID() != null
                        ? cat.dnDbidToPlaces.getOrDefault(dn.getDBID(), Collections.emptyList())
                        : Collections.emptyList();
                List<String> dnGroups = dn.getDBID() != null
                        ? cat.dnDbidToDnGroups.getOrDefault(dn.getDBID(), Collections.emptyList())
                        : Collections.emptyList();

                List<LookupRelationDto> rels = new ArrayList<>();
                List<String> relSummaries = new ArrayList<>();
                for (CfgPlace pl : places) {
                    LookupRelationDto rel = new LookupRelationDto();
                    rel.relType = "Place";
                    rel.targetCategory = "Place";
                    rel.targetKey = safe(pl.getName());
                    rel.targetName = safe(pl.getName());
                    rel.targetPath = cat.resolveFolderDisplayPath(pl.getObjectPath(), pl.getFolderId());
                    rels.add(rel);
                    relSummaries.add("Place:" + rel.targetName);
                }
                for (String dg : dnGroups) {
                    LookupRelationDto rel = new LookupRelationDto();
                    rel.relType = "DN Group";
                    rel.targetCategory = "Group";
                    rel.targetKey = dg;
                    rel.targetName = dg;
                    rels.add(rel);
                    relSummaries.add("DNG:" + dg);
                }

                List<String> anomalies = new ArrayList<>();
                if (dn.getType() == CfgDNType.CFGExtension && places.isEmpty()) {
                    anomalies.add("Place 미연결");
                }
                if (dn.getType() == CfgDNType.CFGACDPosition && !loginCodes.contains(num)) {
                    anomalies.add("대응 AgentLogin 없음");
                }

                LookupItemDto item = new LookupItemDto();
                item.id = "CFG:DN:" + str(dn.getDBID());
                item.source = "Config";
                item.category = "DN";
                item.subType = subType;
                item.dbid = dn.getDBID();
                item.key = num;
                item.name = name.isEmpty() ? num : name;
                item.switchName = sw;
                item.customerInferred = cust;
                item.folderPath = path;
                item.relationSummary = String.join(", ", relSummaries);
                item.relations = rels;
                item.anomalies = anomalies;
                item.state = dn.getState() != null ? dn.getState().name() : "";
                item.attributes.put("Number", num);
                item.attributes.put("Alias", alias);
                item.attributes.put("Type", dn.getType() != null ? dn.getType().name() : "");
                item.attributes.put("RouteType", dn.getRouteType() != null ? dn.getRouteType().name() : "");
                item.attributes.put("RegisterAll", dn.getRegisterAll() != null ? dn.getRegisterAll().name() : "");
                item.attributes.put("Trunks", str(dn.getTrunks()));
                item.attributes.put("UserProperties", CmCatalogSnapshotLoader.flattenUserProperties(dn.getUserProperties()));

                if (matchesLookupQuery(item, query, exact)) out.add(item);
            }
        }

        if (wantsCategory(catFilter, "Place")) {
            for (CfgPlace pl : cat.places) {
                String path = cat.resolveFolderDisplayPath(pl.getObjectPath(), pl.getFolderId());
                String cust = cat.inferCustomer(pl.getFolderId(), null);
                if (!matchesCustomer(custFilter, cust, path)) continue;

                String name = safe(pl.getName());
                List<LookupRelationDto> rels = new ArrayList<>();
                List<String> dnNums = new ArrayList<>();
                if (pl.getDNDBIDs() != null) {
                    for (Integer dnDbid : pl.getDNDBIDs()) {
                        CfgDN dn = cat.dnByDbid.get(dnDbid);
                        String dnNum = dn != null ? safe(dn.getNumber()) : ("DBID#" + dnDbid);
                        dnNums.add(dnNum);
                        LookupRelationDto rel = new LookupRelationDto();
                        rel.relType = "DN";
                        rel.targetCategory = "DN";
                        rel.targetKey = dnNum;
                        rel.targetName = dnNum;
                        rel.targetPath = dn != null ? cat.resolveFolderDisplayPath(dn.getObjectPath(), dn.getFolderId()) : "";
                        rels.add(rel);
                    }
                }
                List<String> pgs = pl.getDBID() != null
                        ? cat.placeDbidToPlaceGroups.getOrDefault(pl.getDBID(), Collections.emptyList())
                        : Collections.emptyList();
                for (String pg : pgs) {
                    LookupRelationDto rel = new LookupRelationDto();
                    rel.relType = "Place Group";
                    rel.targetCategory = "Group";
                    rel.targetKey = pg;
                    rel.targetName = pg;
                    rels.add(rel);
                }

                LookupItemDto item = new LookupItemDto();
                item.id = "CFG:Place:" + str(pl.getDBID());
                item.source = "Config";
                item.category = "Place";
                item.subType = "Place";
                item.dbid = pl.getDBID();
                item.key = name;
                item.name = name;
                item.switchName = "-";
                item.customerInferred = cust;
                item.folderPath = path;
                item.relationSummary = "DN:[" + String.join(",", dnNums) + "]" + (pgs.isEmpty() ? "" : " PG:[" + String.join(",", pgs) + "]");
                item.relations = rels;
                if (dnNums.isEmpty()) item.anomalies.add("연결 DN 없음");
                item.state = pl.getState() != null ? pl.getState().name() : "";
                item.attributes.put("Name", name);
                item.attributes.put("DNs", String.join(", ", dnNums));
                item.attributes.put("PlaceGroups", String.join(", ", pgs));
                item.attributes.put("UserProperties", CmCatalogSnapshotLoader.flattenUserProperties(pl.getUserProperties()));

                if (matchesLookupQuery(item, query, exact)) out.add(item);
            }
        }

        if (wantsCategory(catFilter, "AgentLogin")) {
            for (CfgAgentLogin al : cat.logins) {
                String path = cat.resolveFolderDisplayPath(al.getObjectPath(), al.getFolderId());
                String cust = cat.inferCustomer(al.getFolderId(), null);
                if (!matchesCustomer(custFilter, cust, path)) continue;

                String code = safe(al.getLoginCode());
                List<CfgPerson> owners = al.getDBID() != null
                        ? cat.loginDbidToPersons.getOrDefault(al.getDBID(), Collections.emptyList())
                        : Collections.emptyList();
                List<LookupRelationDto> rels = new ArrayList<>();
                List<String> ownerNames = new ArrayList<>();
                for (CfgPerson p : owners) {
                    LookupRelationDto rel = new LookupRelationDto();
                    rel.relType = "Person";
                    rel.targetCategory = "Person";
                    rel.targetKey = safe(p.getEmployeeID());
                    rel.targetName = safe(p.getUserName());
                    rel.targetPath = cat.resolveFolderDisplayPath(p.getObjectPath(), p.getFolderId());
                    rels.add(rel);
                    ownerNames.add(safe(p.getUserName()) + "(" + safe(p.getFirstName()) + ")");
                }

                List<String> anomalies = new ArrayList<>();
                if (!acdNumbers.contains(code)) anomalies.add("대응 ACD Position 없음");
                if (owners.isEmpty()) anomalies.add("Person 미할당");

                LookupItemDto item = new LookupItemDto();
                item.id = "CFG:Login:" + str(al.getDBID());
                item.source = "Config";
                item.category = "AgentLogin";
                item.subType = "Agent Login";
                item.dbid = al.getDBID();
                item.key = code;
                item.name = code;
                item.switchName = cat.resolveSwitchName(al.getSwitchDBID());
                item.customerInferred = cust;
                item.folderPath = path;
                item.relationSummary = ownerNames.isEmpty() ? "미할당" : ("상담사: " + String.join(", ", ownerNames));
                item.relations = rels;
                item.anomalies = anomalies;
                item.state = al.getState() != null ? al.getState().name() : "";
                item.attributes.put("LoginCode", code);
                item.attributes.put("UseOverride", al.getUseOverride() != null ? al.getUseOverride().name() : "");
                item.attributes.put("Override", safe(al.getOverride()));
                item.attributes.put("AssignedPersons", String.join(", ", ownerNames));
                item.attributes.put("UserProperties", CmCatalogSnapshotLoader.flattenUserProperties(al.getUserProperties()));

                if (matchesLookupQuery(item, query, exact)) out.add(item);
            }
        }

        if (wantsCategory(catFilter, "Person")) {
            for (CfgPerson p : cat.persons) {
                String path = cat.resolveFolderDisplayPath(p.getObjectPath(), p.getFolderId());
                String cust = cat.inferCustomer(p.getFolderId(), null);
                if (!matchesCustomer(custFilter, cust, path)) continue;

                String userName = safe(p.getUserName());
                String empId = safe(p.getEmployeeID());
                String fn = safe(p.getFirstName());
                String ln = safe(p.getLastName());
                boolean isAgent = (p.getIsAgent() == CfgFlag.CFGTrue);

                List<LookupRelationDto> rels = new ArrayList<>();
                List<String> loginStrs = new ArrayList<>();
                if (p.getAgentInfo() != null && p.getAgentInfo().getAgentLogins() != null) {
                    for (CfgAgentLoginInfo ali : p.getAgentInfo().getAgentLogins()) {
                        Integer lDbid = ali.getAgentLoginDBID();
                        CfgAgentLogin al = lDbid != null ? cat.loginByDbid.get(lDbid) : null;
                        String code = al != null ? safe(al.getLoginCode()) : ("DBID#" + lDbid);
                        loginStrs.add(code);
                        LookupRelationDto rel = new LookupRelationDto();
                        rel.relType = "AgentLogin";
                        rel.targetCategory = "AgentLogin";
                        rel.targetKey = code;
                        rel.targetName = code;
                        rel.targetPath = al != null ? cat.resolveFolderDisplayPath(al.getObjectPath(), al.getFolderId()) : "";
                        rels.add(rel);
                    }
                }
                List<String> ags = p.getDBID() != null
                        ? cat.personDbidToAgentGroups.getOrDefault(p.getDBID(), Collections.emptyList())
                        : Collections.emptyList();
                String skills = CmCatalogSnapshotLoader.formatSkillSummary(p, cat.skillNameByDbid);

                LookupItemDto item = new LookupItemDto();
                item.id = "CFG:Person:" + str(p.getDBID());
                item.source = "Config";
                item.category = "Person";
                item.subType = isAgent ? "Agent" : "Non-Agent";
                item.dbid = p.getDBID();
                item.key = !empId.isEmpty() ? empId : userName;
                item.name = (!fn.isEmpty() ? (userName + " (" + fn + ")") : userName);
                item.switchName = "-";
                item.customerInferred = cust;
                item.folderPath = path;
                item.relationSummary = "Login:[" + String.join(",", loginStrs) + "]"
                        + (ags.isEmpty() ? "" : " AG:[" + String.join(",", ags) + "]")
                        + (skills.isEmpty() ? "" : " Skill:[" + skills + "]");
                item.relations = rels;
                if (isAgent && loginStrs.isEmpty()) item.anomalies.add("AgentLogin 미지정");
                item.state = p.getState() != null ? p.getState().name() : "";
                item.attributes.put("UserName", userName);
                item.attributes.put("EmployeeID", empId);
                item.attributes.put("FirstName", fn);
                item.attributes.put("LastName", ln);
                item.attributes.put("IsAgent", String.valueOf(isAgent));
                item.attributes.put("AgentLogins", String.join(", ", loginStrs));
                item.attributes.put("AgentGroups", String.join(", ", ags));
                item.attributes.put("Skills", skills);
                item.attributes.put("UserProperties", CmCatalogSnapshotLoader.flattenUserProperties(p.getUserProperties()));

                if (matchesLookupQuery(item, query, exact)) out.add(item);
            }
        }

        if (wantsCategory(catFilter, "Group")) {
            for (CfgPlaceGroup pg : cat.placeGroups) {
                String pgName = pg.getGroupInfo() != null ? safe(pg.getGroupInfo().getName()) : "";
                String path = cat.resolveFolderDisplayPath(pg.getObjectPath(), pg.getFolderId());
                String cust = cat.inferCustomer(pg.getFolderId(), pgName);
                if (!matchesCustomer(custFilter, cust, path) && !pgName.equalsIgnoreCase(custFilter)) continue;

                List<String> members = new ArrayList<>();
                if (pg.getPlaceDBIDs() != null) {
                    for (Integer pDbid : pg.getPlaceDBIDs()) {
                        CfgPlace pl = cat.placeByDbid.get(pDbid);
                        members.add(pl != null ? safe(pl.getName()) : ("DBID#" + pDbid));
                    }
                }
                LookupItemDto item = new LookupItemDto();
                item.id = "CFG:PG:" + str(pg.getDBID());
                item.source = "Config";
                item.category = "Group";
                item.subType = "Place Group";
                item.dbid = pg.getDBID();
                item.key = pgName;
                item.name = pgName;
                item.switchName = "-";
                item.customerInferred = cust;
                item.folderPath = path;
                item.relationSummary = "Place 멤버 " + members.size() + "건";
                item.state = pg.getGroupInfo() != null && pg.getGroupInfo().getState() != null ? pg.getGroupInfo().getState().name() : "";
                item.attributes.put("Places", String.join(", ", members));
                if (matchesLookupQuery(item, query, exact)) out.add(item);
            }

            for (CfgAgentGroup ag : cat.agentGroups) {
                String agName = ag.getGroupInfo() != null ? safe(ag.getGroupInfo().getName()) : "";
                String path = cat.resolveFolderDisplayPath(ag.getObjectPath(), ag.getFolderId());
                String cust = cat.inferCustomer(ag.getFolderId(), agName);
                if (!matchesCustomer(custFilter, cust, path)) continue;

                int cnt = ag.getAgentDBIDs() != null ? ag.getAgentDBIDs().size() : 0;
                LookupItemDto item = new LookupItemDto();
                item.id = "CFG:AG:" + str(ag.getDBID());
                item.source = "Config";
                item.category = "Group";
                item.subType = "Agent Group";
                item.dbid = ag.getDBID();
                item.key = agName;
                item.name = agName;
                item.switchName = "-";
                item.customerInferred = cust;
                item.folderPath = path;
                item.relationSummary = "상담사 멤버 " + cnt + "건";
                item.state = ag.getGroupInfo() != null && ag.getGroupInfo().getState() != null ? ag.getGroupInfo().getState().name() : "";
                if (matchesLookupQuery(item, query, exact)) out.add(item);
            }

            for (CfgDNGroup dg : cat.dnGroups) {
                String dgName = dg.getGroupInfo() != null ? safe(dg.getGroupInfo().getName()) : "";
                String path = cat.resolveFolderDisplayPath(dg.getObjectPath(), dg.getFolderId());
                String cust = cat.inferCustomer(dg.getFolderId(), dgName);
                if (!matchesCustomer(custFilter, cust, path)) continue;

                List<String> dns = new ArrayList<>();
                if (dg.getDNs() != null) {
                    for (CfgDNInfo info : dg.getDNs()) {
                        CfgDN d = info.getDNDBID() != null ? cat.dnByDbid.get(info.getDNDBID()) : null;
                        dns.add(d != null ? safe(d.getNumber()) : ("DBID#" + info.getDNDBID()));
                    }
                }
                LookupItemDto item = new LookupItemDto();
                item.id = "CFG:DNG:" + str(dg.getDBID());
                item.source = "Config";
                item.category = "Group";
                item.subType = "DN Group";
                item.dbid = dg.getDBID();
                item.key = dgName;
                item.name = dgName;
                item.switchName = "-";
                item.customerInferred = cust;
                item.folderPath = path;
                item.relationSummary = "DN 멤버 " + dns.size() + "건 (" + truncate(String.join(", ", dns), 80) + ")";
                item.state = dg.getGroupInfo() != null && dg.getGroupInfo().getState() != null ? dg.getGroupInfo().getState().name() : "";
                item.attributes.put("DNs", String.join(", ", dns));
                if (matchesLookupQuery(item, query, exact)) out.add(item);
            }
        }

        if (wantsCategory(catFilter, "Script")) {
            for (CfgScript sc : cat.scripts) {
                String path = cat.resolveFolderDisplayPath(sc.getObjectPath(), sc.getFolderId());
                String cust = cat.inferCustomer(sc.getFolderId(), null);
                if (!matchesCustomer(custFilter, cust, path)) continue;

                LookupItemDto item = new LookupItemDto();
                item.id = "CFG:Script:" + str(sc.getDBID());
                item.source = "Config";
                item.category = "Script";
                item.subType = sc.getType() != null ? sc.getType().name() : "Script";
                item.dbid = sc.getDBID();
                item.key = safe(sc.getName());
                item.name = safe(sc.getName());
                item.switchName = "-";
                item.customerInferred = cust;
                item.folderPath = path;
                item.relationSummary = "Index=" + sc.getIndex();
                item.state = sc.getState() != null ? sc.getState().name() : "";
                item.attributes.put("Type", item.subType);
                item.attributes.put("Index", str(sc.getIndex()));
                if (matchesLookupQuery(item, query, exact)) out.add(item);
            }
        }
    }

    private int searchDialPlanDatabase(DialPlanDatabaseDto db, String query, String custFilter,
                                       boolean exact, List<LookupItemDto> out) {
        int totalScanned = 0;
        if (db == null) return 0;

        if (db.centers != null) {
            for (DialPlanCenterDto c : db.centers) {
                String custRef = !safe(c.cmCustomerName).isEmpty() ? safe(c.cmCustomerName) : safe(c.project);
                boolean custMatch = custFilter.isEmpty()
                        || containsIgnoreCase(c.project, custFilter)
                        || containsIgnoreCase(c.cmCustomerName, custFilter);

                List<DialPlanLineDto> lines = (c.lines != null && !c.lines.isEmpty())
                        ? c.lines
                        : Collections.singletonList(new DialPlanLineDto());

                for (int idx = 0; idx < lines.size(); idx++) {
                    totalScanned++;
                    if (!custMatch) continue;
                    DialPlanLineDto ln = lines.get(idx);

                    LookupItemDto item = new LookupItemDto();
                    item.id = "DP:LINE:" + safe(c.id) + "#" + idx;
                    item.source = "DialPlan";
                    item.category = "DialPlan";
                    item.subType = "선번장 회선";
                    item.key = firstNonEmpty(ln.phoneExt, ln.mainNumber, ln.incomingNumber, ln.inboundRsi, ln.loginId, c.project);
                    item.name = safe(c.project) + (safe(ln.subTask).isEmpty() ? "" : (" - " + safe(ln.subTask)));
                    item.switchName = safe(c.location);
                    item.customerInferred = custRef;
                    item.folderPath = "[" + safe(c.status) + "] " + safe(c.location) + " > " + safe(c.project);
                    item.state = safe(c.status);

                    List<String> relParts = new ArrayList<>();
                    if (!safe(ln.mainNumber).isEmpty()) relParts.add("대표:" + ln.mainNumber);
                    if (!safe(ln.incomingNumber).isEmpty()) relParts.add("착신:" + ln.incomingNumber);
                    if (!safe(ln.inboundRsi).isEmpty()) relParts.add("인입RSI:" + ln.inboundRsi);
                    if (!safe(ln.agentTransferRsi).isEmpty()) relParts.add("상담RSI:" + ln.agentTransferRsi);
                    if (!safe(ln.phoneExt).isEmpty()) relParts.add("내선:" + ln.phoneExt);
                    if (!safe(ln.loginId).isEmpty()) relParts.add("Login:" + ln.loginId);
                    if (!safe(ln.entityNo).isEmpty()) relParts.add("Ent:" + ln.entityNo);
                    if (!safe(ln.agentPg).isEmpty()) relParts.add("PG:" + ln.agentPg);
                    item.relationSummary = String.join(" | ", relParts);

                    putIfNotBlank(item.attributes, "상태", c.status);
                    putIfNotBlank(item.attributes, "위치", c.location);
                    putIfNotBlank(item.attributes, "프로젝트", c.project);
                    putIfNotBlank(item.attributes, "Config연동", c.cmCustomerName);
                    putIfNotBlank(item.attributes, "세부업무", ln.subTask);
                    putIfNotBlank(item.attributes, "대표번호", ln.mainNumber);
                    putIfNotBlank(item.attributes, "통신사", ln.carrier);
                    putIfNotBlank(item.attributes, "대표번호명의", ln.ownerName);
                    putIfNotBlank(item.attributes, "착신번호", ln.incomingNumber);
                    putIfNotBlank(item.attributes, "인입RSI", ln.inboundRsi);
                    putIfNotBlank(item.attributes, "IVR채널", ln.ivrPdsChannel);
                    putIfNotBlank(item.attributes, "IVR-Fw Pilot", ln.ivrFwPilot);
                    putIfNotBlank(item.attributes, "상담연결RSI", ln.agentTransferRsi);
                    putIfNotBlank(item.attributes, "Agent Pilot", ln.agentPilot);
                    putIfNotBlank(item.attributes, "Agent Queue", ln.agentQueue);
                    putIfNotBlank(item.attributes, "Agent PG", ln.agentPg);
                    putIfNotBlank(item.attributes, "Phone 내선", ln.phoneExt);
                    putIfNotBlank(item.attributes, "Login-ID", ln.loginId);
                    putIfNotBlank(item.attributes, "Call Type", ln.callType);
                    putIfNotBlank(item.attributes, "Entity NO", ln.entityNo);
                    putIfNotBlank(item.attributes, "Trunk 그룹 NO", ln.trunkGroupNo);
                    putIfNotBlank(item.attributes, "테스트 IVR DN", ln.testIvrDn);
                    putIfNotBlank(item.attributes, "AP URL", c.apUrl);
                    putIfNotBlank(item.attributes, "비고", ln.note);

                    if (matchesLookupQuery(item, query, exact)) out.add(item);
                }
            }
        }

        if (db.priTrunks != null) {
            for (int i = 0; i < db.priTrunks.size(); i++) {
                totalScanned++;
                PriTrunkRowDto r = db.priTrunks.get(i);
                if (!custFilter.isEmpty() && !containsIgnoreCase(r.centerName, custFilter)) continue;
                LookupItemDto item = new LookupItemDto();
                item.id = "DP:PRI:" + i;
                item.source = "DialPlan";
                item.category = "DialPlan";
                item.subType = "PRI 현황";
                item.key = firstNonEmpty(r.didRange, r.tgNew, r.boardSlot);
                item.name = safe(r.centerName) + " (" + safe(r.trunkGroupName) + ")";
                item.switchName = safe(r.carrier);
                item.customerInferred = safe(r.centerName);
                item.folderPath = "PRI현황 > " + safe(r.boardSlot) + " / TG " + safe(r.tgNew);
                item.relationSummary = "DID:" + safe(r.didRange) + " | 가입자:" + safe(r.subscriberNo);
                item.state = safe(r.status);
                putIfNotBlank(item.attributes, "실장보드", r.boardSlot);
                putIfNotBlank(item.attributes, "TG신규", r.tgNew);
                putIfNotBlank(item.attributes, "DID대역", r.didRange);
                putIfNotBlank(item.attributes, "가입자번호", r.subscriberNo);
                putIfNotBlank(item.attributes, "중계번호", r.relayNo);
                putIfNotBlank(item.attributes, "비고", r.note);
                if (matchesLookupQuery(item, query, exact)) out.add(item);
            }
        }

        if (db.entities != null) {
            for (int i = 0; i < db.entities.size(); i++) {
                totalScanned++;
                EntityMasterRowDto r = db.entities.get(i);
                if (!custFilter.isEmpty() && !containsIgnoreCase(r.entityName, custFilter)) continue;
                LookupItemDto item = new LookupItemDto();
                item.id = "DP:ENT:" + i;
                item.source = "DialPlan";
                item.category = "DialPlan";
                item.subType = "Entity 마스터";
                item.key = safe(r.entityNo);
                item.name = safe(r.entityName);
                item.switchName = "-";
                item.customerInferred = safe(r.entityName);
                item.folderPath = "Entity마스터 > Entity " + safe(r.entityNo);
                item.relationSummary = "Disc.Num: " + safe(r.discNum);
                putIfNotBlank(item.attributes, "Entity", r.entityNo);
                putIfNotBlank(item.attributes, "엔티티명", r.entityName);
                putIfNotBlank(item.attributes, "Disc.Num", r.discNum);
                putIfNotBlank(item.attributes, "비고", r.note);
                if (matchesLookupQuery(item, query, exact)) out.add(item);
            }
        }

        if (db.ipIvrChannels != null) {
            for (int i = 0; i < db.ipIvrChannels.size(); i++) {
                totalScanned++;
                IpIvrChannelRowDto r = db.ipIvrChannels.get(i);
                if (!custFilter.isEmpty() && !containsIgnoreCase(r.centerName, custFilter)) continue;
                LookupItemDto item = new LookupItemDto();
                item.id = "DP:IPIVR:" + i;
                item.source = "DialPlan";
                item.category = "DialPlan";
                item.subType = "IP-IVR 채널";
                item.key = safe(r.ivrDn);
                item.name = safe(r.centerName) + " (" + safe(r.deviceName) + ")";
                item.switchName = safe(r.deviceName);
                item.customerInferred = safe(r.centerName);
                item.folderPath = "IP_IVR > " + safe(r.deviceName);
                item.relationSummary = "IVR DN:" + safe(r.ivrDn) + " | 채널:" + safe(r.channelCount);
                putIfNotBlank(item.attributes, "장비명", r.deviceName);
                putIfNotBlank(item.attributes, "IVR DN", r.ivrDn);
                putIfNotBlank(item.attributes, "채널수", r.channelCount);
                putIfNotBlank(item.attributes, "비고", r.note);
                if (matchesLookupQuery(item, query, exact)) out.add(item);
            }
        }

        if (db.dvgPrompts != null) {
            for (int i = 0; i < db.dvgPrompts.size(); i++) {
                totalScanned++;
                DvgPromptRowDto r = db.dvgPrompts.get(i);
                if (!custFilter.isEmpty() && !containsIgnoreCase(r.content, custFilter) && !containsIgnoreCase(r.category, custFilter)) continue;
                LookupItemDto item = new LookupItemDto();
                item.id = "DP:DVG:" + i;
                item.source = "DialPlan";
                item.category = "DialPlan";
                item.subType = "D.V.G 멘트";
                item.key = safe(r.dvgNo);
                item.name = safe(r.content);
                item.switchName = safe(r.board);
                item.customerInferred = safe(r.category);
                item.folderPath = "D.V.G멘트 > " + safe(r.band) + " > " + safe(r.category);
                item.relationSummary = "DVG:" + safe(r.dvgNo) + " (" + safe(r.durationSec) + "s)";
                putIfNotBlank(item.attributes, "대역", r.band);
                putIfNotBlank(item.attributes, "내용", r.content);
                putIfNotBlank(item.attributes, "DVG번호", r.dvgNo);
                putIfNotBlank(item.attributes, "보드", r.board);
                if (matchesLookupQuery(item, query, exact)) out.add(item);
            }
        }

        if (db.gpaBoards != null) {
            for (int i = 0; i < db.gpaBoards.size(); i++) {
                totalScanned++;
                if (!custFilter.isEmpty()) continue;
                GpaBoardRowDto r = db.gpaBoards.get(i);
                LookupItemDto item = new LookupItemDto();
                item.id = "DP:GPA:" + i;
                item.source = "DialPlan";
                item.category = "DialPlan";
                item.subType = "GPA 보드";
                item.key = safe(r.boardLocation);
                item.name = safe(r.boardLocation);
                item.folderPath = "GPA시간 > " + safe(r.boardLocation);
                item.relationSummary = "잔여시간: " + safe(r.remainingTime);
                putIfNotBlank(item.attributes, "잔여시간", r.remainingTime);
                putIfNotBlank(item.attributes, "비고", r.note);
                if (matchesLookupQuery(item, query, exact)) out.add(item);
            }
        }

        if (db.pbxHardware != null) {
            for (int i = 0; i < db.pbxHardware.size(); i++) {
                totalScanned++;
                if (!custFilter.isEmpty()) continue;
                PbxHardwareRowDto r = db.pbxHardware.get(i);
                LookupItemDto item = new LookupItemDto();
                item.id = "DP:PBX:" + i;
                item.source = "DialPlan";
                item.category = "DialPlan";
                item.subType = "PBX 보드/IP";
                item.key = firstNonEmpty(r.ipAddress, r.boardSlot);
                item.name = safe(r.pbxSet) + " " + safe(r.boardName);
                item.folderPath = "PBX_IP정보 > " + safe(r.boardSlot);
                item.relationSummary = "IP:" + safe(r.ipAddress) + " | MAC:" + safe(r.macAddress);
                putIfNotBlank(item.attributes, "IP", r.ipAddress);
                putIfNotBlank(item.attributes, "MAC", r.macAddress);
                putIfNotBlank(item.attributes, "보드", r.boardSlot);
                if (matchesLookupQuery(item, query, exact)) out.add(item);
            }
        }

        return totalScanned;
    }

    public CenterAuditResponse auditCenter(CenterAuditRequest req) throws Exception {
        long startNs = System.nanoTime();
        String targetCust = safe(req.customerName);
        if ("전체".equals(targetCust)) targetCust = "";

        LoadedCatalog cat = catalogLoader.load(req.refresh, true);
        FolderIndex idx = cat.folderIdx;
        String sw = sessionManager.getSwitchName();

        List<CustomerRecord> allCusts = customerCatalog.loadAll();
        List<CustomerRecord> targets = new ArrayList<>();
        for (CustomerRecord c : allCusts) {
            if (targetCust.isEmpty() || targetCust.equalsIgnoreCase(safe(c.name))) {
                targets.add(c);
            }
        }
        if (!targetCust.isEmpty() && targets.isEmpty()) {
            throw new IllegalArgumentException("고객사 '" + targetCust + "'를 찾을 수 없습니다.");
        }

        CenterAuditResponse resp = new CenterAuditResponse();
        resp.customerName = targetCust.isEmpty() ? "전체" : targetCust;
        resp.totalCustomersAudited = targets.size();

        int okPairs = 0, warnPairs = 0, errPairs = 0;

        for (CustomerRecord cust : targets) {
            String cname = safe(cust.name);
            int custIssues = 0;
            boolean foldersOk = true;

            CfgFolder personsFolder = resolveFolder(idx, Arrays.asList("Configuration", "Environment", "Persons"), cust.floor, cname);
            CfgFolder placeFolder = resolveFolder(idx, Arrays.asList("Configuration", "Environment", "Places", "AGENT"), cust.place, cname);
            CfgFolder loginFolder = resolveFolder(idx, Arrays.asList("Configuration", "Environment", "Switches", sw, "Agent Logins"), cust.agentLogin, cname);
            CfgFolder acdFolder = resolveFolder(idx, Arrays.asList("Configuration", "Environment", "Switches", sw, "DNs", "ACDPosition"), cust.acdPosition, cname);
            CfgFolder dnFolder = resolveFolder(idx, Arrays.asList("Configuration", "Environment", "Switches", sw, "DNs", "AGENT_DN"), cust.agentDn, cname);
            CfgFolder rsiFolder = resolveFolder(idx, Arrays.asList("Configuration", "Environment", "Switches", sw, "DNs", "RSI"), cust.rsi, cname);

            if (personsFolder == null || placeFolder == null || loginFolder == null || acdFolder == null || dnFolder == null || rsiFolder == null) {
                foldersOk = false;
                List<String> missing = new ArrayList<>();
                if (personsFolder == null) missing.add("Persons");
                if (placeFolder == null) missing.add("Places/AGENT");
                if (loginFolder == null) missing.add("Agent Logins");
                if (acdFolder == null) missing.add("ACDPosition");
                if (dnFolder == null) missing.add("AGENT_DN");
                if (rsiFolder == null) missing.add("RSI");
                CenterAuditIssueDto issue = new CenterAuditIssueDto();
                issue.severity = "ERROR";
                issue.customer = cname;
                issue.code = "MISSING_FOLDER";
                issue.target = cname;
                issue.detail = "필수 Config 폴더 누락: " + String.join(", ", missing);
                resp.issues.add(issue);
                custIssues++;
            }

            List<CfgDN> agentDns = filterByFolder(cat.dns, dnFolder, CfgDNType.CFGExtension);
            List<CfgPlace> places = filterPlacesByFolder(cat.places, placeFolder);
            List<CfgAgentLogin> logins = filterLoginsByFolder(cat.logins, loginFolder);
            List<CfgDN> acdDns = filterByFolder(cat.dns, acdFolder, CfgDNType.CFGACDPosition);
            List<CfgPerson> persons = filterPersonsByFolder(cat.persons, personsFolder);
            List<CfgDN> rsis = filterRsiByFolder(cat.dns, rsiFolder);

            Map<String, CfgPlace> placeByName = new HashMap<>();
            for (CfgPlace pl : places) placeByName.put(safe(pl.getName()), pl);
            Set<String> seenDnNums = new TreeSet<>();
            for (CfgDN d : agentDns) seenDnNums.add(safe(d.getNumber()));
            for (CfgPlace pl : places) seenDnNums.add(safe(pl.getName()));

            for (String num : seenDnNums) {
                CfgDN d = findDnByNum(agentDns, num);
                CfgPlace pl = placeByName.get(num);
                CenterPairRowDto pr = new CenterPairRowDto();
                pr.kind = "DN↔Place";
                pr.customer = cname;
                pr.number = num;
                pr.primaryExists = d != null;
                pr.primaryPath = d != null ? cat.resolveFolderDisplayPath(d.getObjectPath(), d.getFolderId()) : "-";
                pr.secondaryKey = num;
                pr.secondaryExists = pl != null;
                pr.secondaryPath = pl != null ? cat.resolveFolderDisplayPath(pl.getObjectPath(), pl.getFolderId()) : "-";

                if (d != null && pl != null) {
                    boolean linked = pl.getDNDBIDs() != null && d.getDBID() != null && pl.getDNDBIDs().contains(d.getDBID());
                    pr.linkedInfo = linked ? "연결됨" : "Place에 DN 미연결";
                    pr.status = linked ? "OK" : "WARN";
                    pr.note = linked ? "" : "Place 속성에서 DN 연결 필요";
                    if (linked) okPairs++;
                    else {
                        warnPairs++;
                        addIssue(resp, "WARN", cname, "UNLINKED_DN_PLACE", num, "DN과 Place가 존재하지만 상호 연결되어 있지 않음", pr.primaryPath);
                        custIssues++;
                    }
                } else {
                    pr.status = "ERROR";
                    pr.linkedInfo = (d == null) ? "Agent DN 누락" : "Place 누락";
                    pr.note = "대응 객체 누락";
                    errPairs++;
                    addIssue(resp, "ERROR", cname, d == null ? "MISSING_AGENT_DN" : "MISSING_PLACE", num, pr.linkedInfo, pr.primaryExists ? pr.primaryPath : pr.secondaryPath);
                    custIssues++;
                }
                if (resp.pairRows.size() < 4000) resp.pairRows.add(pr);
            }

            Map<String, CfgAgentLogin> loginByCode = new HashMap<>();
            for (CfgAgentLogin al : logins) loginByCode.put(safe(al.getLoginCode()), al);
            Map<String, CfgDN> acdByNum = new HashMap<>();
            for (CfgDN a : acdDns) acdByNum.put(safe(a.getNumber()), a);

            Set<String> allCtiCodes = new TreeSet<>();
            allCtiCodes.addAll(loginByCode.keySet());
            allCtiCodes.addAll(acdByNum.keySet());

            for (String code : allCtiCodes) {
                CfgAgentLogin al = loginByCode.get(code);
                CfgDN acd = acdByNum.get(code);
                List<CfgPerson> assigned = (al != null && al.getDBID() != null)
                        ? cat.loginDbidToPersons.getOrDefault(al.getDBID(), Collections.emptyList())
                        : Collections.emptyList();

                CenterPairRowDto pr = new CenterPairRowDto();
                pr.kind = "Login↔ACD";
                pr.customer = cname;
                pr.number = code;
                pr.primaryExists = al != null;
                pr.primaryPath = al != null ? cat.resolveFolderDisplayPath(al.getObjectPath(), al.getFolderId()) : "-";
                pr.secondaryKey = code;
                pr.secondaryExists = acd != null;
                pr.secondaryPath = acd != null ? cat.resolveFolderDisplayPath(acd.getObjectPath(), acd.getFolderId()) : "-";
                if (!assigned.isEmpty()) {
                    List<String> names = new ArrayList<>();
                    for (CfgPerson p : assigned) names.add(safe(p.getUserName()));
                    pr.linkedInfo = "상담사: " + String.join(", ", names);
                } else {
                    pr.linkedInfo = "미배정(유휴)";
                }

                if (al != null && acd != null) {
                    pr.status = "OK";
                    okPairs++;
                } else {
                    pr.status = "ERROR";
                    pr.note = (al == null) ? "Agent Login 누락" : "ACD Position DN 누락";
                    errPairs++;
                    addIssue(resp, "ERROR", cname, al == null ? "MISSING_AGENT_LOGIN" : "MISSING_ACD_POS", code, pr.note, pr.primaryExists ? pr.primaryPath : pr.secondaryPath);
                    custIssues++;
                }
                if (resp.pairRows.size() < 4000) resp.pairRows.add(pr);
            }

            Map<String, Integer> empDup = new HashMap<>();
            for (CfgPerson p : persons) {
                String emp = safe(p.getEmployeeID());
                if (!emp.isEmpty()) empDup.put(emp, empDup.getOrDefault(emp, 0) + 1);
            }
            for (Map.Entry<String, Integer> e : empDup.entrySet()) {
                if (e.getValue() > 1) {
                    addIssue(resp, "WARN", cname, "DUP_EMPID", e.getKey(), "동일 고객사 폴더 내 중복 사번 " + e.getValue() + "건", "");
                    custIssues++;
                }
            }

            CenterAuditSummaryRowDto sum = new CenterAuditSummaryRowDto();
            sum.customer = cname;
            sum.floor = safe(cust.floor);
            sum.agentDnCount = agentDns.size();
            sum.placeCount = places.size();
            sum.agentLoginCount = logins.size();
            sum.acdPosCount = acdDns.size();
            sum.personCount = persons.size();
            sum.rsiCount = rsis.size();
            sum.issueCount = custIssues;
            sum.foldersOk = foldersOk;
            sum.note = safe(cust.note);
            resp.centerSummaries.add(sum);
        }

        resp.stats.put("totalCustomers", targets.size());
        resp.stats.put("pairCount", resp.pairRows.size());
        resp.stats.put("okPairs", okPairs);
        resp.stats.put("warnPairs", warnPairs);
        resp.stats.put("errPairs", errPairs);
        resp.stats.put("issueCount", resp.issues.size());
        resp.elapsedSeconds = round2((System.nanoTime() - startNs) / 1_000_000_000.0);
        resp.logs.add(String.format(Locale.ROOT,
                "[정합성 감사 완료] 대상 %d개 고객사 | 정상페어 %d | 경고 %d | 오류 %d (%.2f초)",
                targets.size(), okPairs, warnPairs, errPairs, resp.elapsedSeconds));
        return resp;
    }

    private CfgFolder resolveFolder(FolderIndex idx, List<String> base, Object subOrFloor, String cname) {
        if (subOrFloor instanceof List) {
            @SuppressWarnings("unchecked")
            List<String> sub = (List<String>) subOrFloor;
            if (!sub.isEmpty()) {
                CfgFolder f = idx.findBySegments(folderResolver.makePath(base, sub));
                if (f != null) return f;
            }
        }
        CfgFolder direct = idx.findBySegments(folderResolver.makePath(base, Collections.singletonList(cname)));
        if (direct != null) return direct;
        if (subOrFloor instanceof String && !((String) subOrFloor).trim().isEmpty()) {
            return idx.findBySegments(folderResolver.makePath(base, Arrays.asList(((String) subOrFloor).trim(), cname)));
        }
        return null;
    }

    private static List<CfgDN> filterByFolder(List<CfgDN> all, CfgFolder folder, CfgDNType type) {
        List<CfgDN> out = new ArrayList<>();
        if (folder == null || folder.getDBID() == null) return out;
        int fDbid = folder.getDBID();
        for (CfgDN d : all) {
            if (d.getFolderId() != null && d.getFolderId() == fDbid && d.getType() == type) out.add(d);
        }
        return out;
    }

    private static List<CfgDN> filterRsiByFolder(List<CfgDN> all, CfgFolder folder) {
        List<CfgDN> out = new ArrayList<>();
        if (folder == null || folder.getDBID() == null) return out;
        int fDbid = folder.getDBID();
        for (CfgDN d : all) {
            if (d.getFolderId() != null && d.getFolderId() == fDbid
                    && (d.getType() == CfgDNType.CFGRoutingPoint || d.getType() == CfgDNType.CFGExtRoutingPoint)) {
                out.add(d);
            }
        }
        return out;
    }

    private static List<CfgPlace> filterPlacesByFolder(List<CfgPlace> all, CfgFolder folder) {
        List<CfgPlace> out = new ArrayList<>();
        if (folder == null || folder.getDBID() == null) return out;
        int fDbid = folder.getDBID();
        for (CfgPlace p : all) {
            if (p.getFolderId() != null && p.getFolderId() == fDbid) out.add(p);
        }
        return out;
    }

    private static List<CfgAgentLogin> filterLoginsByFolder(List<CfgAgentLogin> all, CfgFolder folder) {
        List<CfgAgentLogin> out = new ArrayList<>();
        if (folder == null || folder.getDBID() == null) return out;
        int fDbid = folder.getDBID();
        for (CfgAgentLogin al : all) {
            if (al.getFolderId() != null && al.getFolderId() == fDbid) out.add(al);
        }
        return out;
    }

    private static List<CfgPerson> filterPersonsByFolder(List<CfgPerson> all, CfgFolder folder) {
        List<CfgPerson> out = new ArrayList<>();
        if (folder == null || folder.getDBID() == null) return out;
        int fDbid = folder.getDBID();
        for (CfgPerson p : all) {
            if (p.getFolderId() != null && p.getFolderId() == fDbid) out.add(p);
        }
        return out;
    }

    private static CfgDN findDnByNum(List<CfgDN> dns, String num) {
        for (CfgDN d : dns) {
            if (num.equals(safe(d.getNumber()))) return d;
        }
        return null;
    }

    private static void addIssue(CenterAuditResponse resp, String sev, String cust, String code,
                                 String target, String detail, String path) {
        CenterAuditIssueDto i = new CenterAuditIssueDto();
        i.severity = sev;
        i.customer = cust;
        i.code = code;
        i.target = target;
        i.detail = detail;
        i.folderPath = path;
        resp.issues.add(i);
    }

    private static boolean wantsCategory(String filter, String cat) {
        return "ALL".equalsIgnoreCase(filter) || filter.equalsIgnoreCase(cat);
    }

    private static boolean matchesCustomer(String filter, String inferred, String path) {
        if (filter.isEmpty()) return true;
        if (filter.equalsIgnoreCase(inferred)) return true;
        return path != null && path.toLowerCase(Locale.ROOT).contains(filter.toLowerCase(Locale.ROOT));
    }

    private static boolean matchesLookupQuery(LookupItemDto item, String query, boolean exact) {
        if (query.isEmpty()) return true;
        if (exact) {
            if (query.equalsIgnoreCase(safe(item.key)) || query.equalsIgnoreCase(safe(item.name))) return true;
            for (String v : item.attributes.values()) {
                if (query.equalsIgnoreCase(safe(v))) return true;
            }
            return false;
        }
        StringBuilder haystack = new StringBuilder();
        haystack.append(safe(item.key)).append('\n')
                .append(safe(item.name)).append('\n')
                .append(safe(item.subType)).append('\n')
                .append(safe(item.customerInferred)).append('\n')
                .append(safe(item.folderPath)).append('\n')
                .append(safe(item.relationSummary));
        for (String v : item.attributes.values()) {
            haystack.append('\n').append(safe(v));
        }
        String hayLower = haystack.toString().toLowerCase(Locale.ROOT);
        String[] terms = query.trim().toLowerCase(Locale.ROOT).split("\\s+");
        for (String term : terms) {
            if (!term.isEmpty() && !hayLower.contains(term)) return false;
        }
        return true;
    }

    private static void putIfNotBlank(Map<String, String> map, String key, String val) {
        if (!safe(val).isEmpty()) map.put(key, safe(val));
    }

    private static boolean containsIgnoreCase(String s, String q) {
        return s != null && q != null && s.toLowerCase(Locale.ROOT).contains(q.toLowerCase(Locale.ROOT));
    }

    private static String firstNonEmpty(String... vals) {
        for (String v : vals) {
            if (!safe(v).isEmpty()) return safe(v);
        }
        return "";
    }

    private static String truncate(String s, int max) {
        return s == null ? "" : (s.length() <= max ? s : s.substring(0, max - 1) + "…");
    }

    private static String safe(String s) { return s == null ? "" : s.trim(); }
    private static String str(Integer v) { return v == null ? "" : String.valueOf(v); }
    private static double round2(double v) { return Math.round(v * 100.0) / 100.0; }
}
