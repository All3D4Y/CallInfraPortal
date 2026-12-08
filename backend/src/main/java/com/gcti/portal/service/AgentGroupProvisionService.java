package com.gcti.portal.service;

import com.genesyslab.platform.applicationblocks.com.IConfService;
import com.genesyslab.platform.applicationblocks.com.objects.CfgAgentGroup;
import com.genesyslab.platform.applicationblocks.com.objects.CfgAgentLoginInfo;
import com.genesyslab.platform.applicationblocks.com.objects.CfgFolder;
import com.genesyslab.platform.applicationblocks.com.objects.CfgGroup;
import com.genesyslab.platform.applicationblocks.com.objects.CfgPerson;
import com.genesyslab.platform.applicationblocks.com.queries.CfgAgentGroupQuery;
import com.genesyslab.platform.applicationblocks.com.queries.CfgAgentLoginQuery;
import com.genesyslab.platform.applicationblocks.com.queries.CfgPersonQuery;
import com.genesyslab.platform.applicationblocks.com.objects.CfgAgentLogin;
import com.genesyslab.platform.commons.collections.KeyValueCollection;
import com.genesyslab.platform.commons.collections.KeyValuePair;
import com.genesyslab.platform.configuration.protocol.types.CfgFlag;
import com.genesyslab.platform.configuration.protocol.types.CfgObjectState;
import com.gcti.portal.ccp.dto.CcpDtos.CcpMappingOverrideDto;
import com.gcti.portal.ccp.service.CcpSubscriptionService;
import com.gcti.portal.ccp.service.CcpTopologyService;
import com.gcti.portal.dto.AgentGroupDtos.AgentGroupAssignRequest;
import com.gcti.portal.dto.AgentGroupDtos.AgentGroupAssignResponse;
import com.gcti.portal.dto.AgentGroupDtos.AgentGroupItemDto;
import com.gcti.portal.dto.AgentGroupDtos.AgentGroupPersonItemDto;
import com.gcti.portal.dto.AgentGroupDtos.AgentGroupWorkspaceRequest;
import com.gcti.portal.dto.AgentGroupDtos.AgentGroupWorkspaceResponse;
import com.gcti.portal.psdk.CmCatalogSnapshotLoader;
import com.gcti.portal.psdk.CmCatalogSnapshotLoader.LoadedCatalog;
import com.gcti.portal.psdk.CmFolderResolver;
import com.gcti.portal.psdk.CmFolderResolver.FolderIndex;
import com.gcti.portal.psdk.CustomerCatalogService;
import com.gcti.portal.psdk.CustomerCatalogService.CustomerRecord;
import com.gcti.portal.psdk.GenesysSessionManager;
import com.gcti.portal.service.AuthService.UserScope;
import java.util.ArrayList;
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
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;

@Service
public class AgentGroupProvisionService {

    private static final Logger log = LoggerFactory.getLogger(AgentGroupProvisionService.class);

    private final GenesysSessionManager sessionManager;
    private final CmFolderResolver folderResolver;
    private final CmCatalogSnapshotLoader catalogLoader;
    private final CustomerCatalogService customerCatalog;
    private final CcpTopologyService topologyService;
    private final CcpSubscriptionService ccpSubscriptionService;
    private final AuthService authService;
    private final AuditService auditService;
    private final SnapshotService snapshotService;

    private final Object groupWriteLock = new Object();

    public AgentGroupProvisionService(
            GenesysSessionManager sessionManager,
            CmFolderResolver folderResolver,
            CmCatalogSnapshotLoader catalogLoader,
            CustomerCatalogService customerCatalog,
            CcpTopologyService topologyService,
            CcpSubscriptionService ccpSubscriptionService,
            AuthService authService,
            AuditService auditService,
            SnapshotService snapshotService) {
        this.sessionManager = sessionManager;
        this.folderResolver = folderResolver;
        this.catalogLoader = catalogLoader;
        this.customerCatalog = customerCatalog;
        this.topologyService = topologyService;
        this.ccpSubscriptionService = ccpSubscriptionService;
        this.authService = authService;
        this.auditService = auditService;
        this.snapshotService = snapshotService;
    }

    public AgentGroupWorkspaceResponse getWorkspace(AgentGroupWorkspaceRequest req) throws Exception {
        long startNs = System.nanoTime();
        CustomerRecord cust = requireCustomer(req != null ? req.customerName : null);

        UserScope scope = authService.getUserScope(auditService.currentUsername());
        if (!scope.canAccessCustomer(cust.name)) {
            throw new AccessDeniedException("해당 센터('" + cust.name + "')에 대한 접근 권한이 없습니다.");
        }
        boolean canCrossCenter = canIncludeOtherCenters(scope);
        boolean wantCrossCenter = req != null && req.includeOtherCenters && canCrossCenter;
        boolean forceRefresh = req != null && req.refresh;

        LoadedCatalog cat = catalogLoader.load(forceRefresh, true);
        FolderIndex folderIdx = cat.folderIdx;

        List<CustomerRecord> allCustomers = cat.customers;
        Set<String> allCustNamesLower = buildCustomerNamesLower(allCustomers);
        List<CfgFolder> agFolders = folderResolver.resolveCustomerAgentGroupFolders(folderIdx, cust);
        List<CfgFolder> pFolders = folderResolver.resolveCustomerPersonsFolders(folderIdx, cust, allCustNamesLower);

        Set<Integer> agFolderDbids = collectDbids(agFolders);
        Set<Integer> pFolderDbids = collectDbids(pFolders);

        Map<String, CcpMappingOverrideDto> overrides = topologyService.loadOverrides();
        CcpMappingOverrideDto ov = overrides.get(cust.name);
        Set<String> overrideGroupNamesLower = new HashSet<>();
        if (ov != null && ov.agentGroups != null) {
            for (String g : ov.agentGroups) {
                if (g != null && !g.trim().isEmpty()) {
                    overrideGroupNamesLower.add(g.trim().toLowerCase(Locale.ROOT));
                }
            }
        }

        List<CfgAgentGroup> matchedGroups = new ArrayList<>();
        for (CfgAgentGroup ag : cat.agentGroups) {
            if (isGroupOwnedByCustomer(ag, cust, agFolderDbids, overrideGroupNamesLower, allCustomers, folderIdx)) {
                matchedGroups.add(ag);
            }
        }
        matchedGroups.sort(Comparator.comparing(AgentGroupProvisionService::groupName));

        // Count how many matched center groups each person DBID belongs to
        Map<Integer, Integer> groupCountByPersonDbid = new HashMap<>();
        Set<Integer> referencedMemberDbids = new LinkedHashSet<>();
        for (CfgAgentGroup ag : matchedGroups) {
            Collection<Integer> ids = ag.getAgentDBIDs();
            if (ids != null) {
                for (Integer pid : ids) {
                    if (pid != null && pid > 0) {
                        referencedMemberDbids.add(pid);
                        groupCountByPersonDbid.put(pid, groupCountByPersonDbid.getOrDefault(pid, 0) + 1);
                    }
                }
            }
        }

        AgentGroupWorkspaceResponse resp = new AgentGroupWorkspaceResponse();
        resp.customer = cust.name;
        resp.restrictedToAssigned = !scope.isUnrestricted();
        resp.canIncludeOtherCenters = canCrossCenter;
        resp.includedOtherCenters = wantCrossCenter;

        for (CfgFolder f : agFolders) {
            String path = folderIdx.resolvePath(f);
            if (!path.isEmpty()) resp.agentGroupFolders.add(path);
        }
        for (CfgFolder f : pFolders) {
            String path = folderIdx.resolvePath(f);
            if (!path.isEmpty()) resp.personFolders.add(path);
        }

        String rootPrefix = "Configuration > Environment > Agent Groups > ";
        for (CfgAgentGroup ag : matchedGroups) {
            AgentGroupItemDto gDto = new AgentGroupItemDto();
            gDto.dbid = ag.getDBID() != null ? ag.getDBID() : 0;
            gDto.name = groupName(ag);
            gDto.folderPath = cat.resolveFolderDisplayPath(ag.getObjectPath(), ag.getFolderId());
            if (gDto.folderPath.startsWith(rootPrefix)) {
                String tail = gDto.folderPath.substring(rootPrefix.length());
                int gtIdx = tail.indexOf(" > ");
                gDto.shortFolder = gtIdx >= 0 ? tail.substring(gtIdx + 3) : "";
            }
            CfgGroup gi = ag.getGroupInfo();
            gDto.state = (gi != null && gi.getState() != null) ? gi.getState().name() : CfgObjectState.CFGEnabled.name();

            String vagReason = detectVirtualGroupReason(ag);
            gDto.virtualGroup = !vagReason.isEmpty();
            gDto.virtualReason = vagReason;

            Set<Integer> uniqMembers = new LinkedHashSet<>();
            if (ag.getAgentDBIDs() != null) {
                for (Integer pid : ag.getAgentDBIDs()) {
                    if (pid != null && pid > 0) uniqMembers.add(pid);
                }
            }
            gDto.memberPersonDbids.addAll(uniqMembers);
            gDto.memberCount = uniqMembers.size();
            resp.groups.add(gDto);
        }

        Set<Integer> centerPersonDbids = new HashSet<>();
        for (CfgPerson p : cat.persons) {
            if (p.getDBID() == null) continue;
            if (p.getFolderId() != null && pFolderDbids.contains(p.getFolderId())) {
                centerPersonDbids.add(p.getDBID());
                AgentGroupPersonItemDto pDto = toPersonDto(p, cat, cust.name, false,
                        groupCountByPersonDbid.getOrDefault(p.getDBID(), 0));
                resp.centerPersons.add(pDto);
            }
        }
        sortPersons(resp.centerPersons);

        for (Integer pid : referencedMemberDbids) {
            if (centerPersonDbids.contains(pid)) continue;
            CfgPerson p = cat.personByDbid.get(pid);
            if (p != null) {
                String inferred = cat.inferCustomer(p.getFolderId(), null);
                resp.extraMembers.add(toPersonDto(p, cat, inferred, true,
                        groupCountByPersonDbid.getOrDefault(pid, 0)));
            }
        }
        sortPersons(resp.extraMembers);

        if (wantCrossCenter) {
            for (CfgPerson p : cat.persons) {
                if (p.getDBID() == null || centerPersonDbids.contains(p.getDBID())) continue;
                if (p.getIsAgent() != CfgFlag.CFGTrue) continue;
                String inferred = cat.inferCustomer(p.getFolderId(), null);
                resp.otherCenterAgents.add(toPersonDto(p, cat, inferred, true,
                        groupCountByPersonDbid.getOrDefault(p.getDBID(), 0)));
            }
            sortPersons(resp.otherCenterAgents);
        }

        resp.elapsedSeconds = round2((System.nanoTime() - startNs) / 1_000_000_000.0);
        return resp;
    }

    public AgentGroupAssignResponse assignMembers(AgentGroupAssignRequest req) throws Exception {
        long startNs = System.nanoTime();
        if (req == null || req.groupDbid <= 0) {
            throw new IllegalArgumentException("유효한 Agent Group DBID가 필요합니다.");
        }
        CustomerRecord cust = requireCustomer(req.customerName);

        UserScope scope = authService.getUserScope(auditService.currentUsername());
        if (!scope.canAccessCustomer(cust.name)) {
            throw new AccessDeniedException("해당 센터('" + cust.name + "')에 대한 접근 권한이 없습니다.");
        }
        boolean canCrossCenter = canIncludeOtherCenters(scope);

        Set<Integer> reqAdds = sanitizeDbids(req.addPersonDbids);
        Set<Integer> reqRemoves = sanitizeDbids(req.removePersonDbids);
        // If same DBID appears in both, add/remove cancel or add wins cleanly without conflict
        reqRemoves.removeAll(reqAdds);

        IConfService service = sessionManager.ensureConnected();

        synchronized (groupWriteLock) {
            CfgAgentGroupQuery agq = new CfgAgentGroupQuery(service);
            agq.setDbid(req.groupDbid);
            CfgAgentGroup targetAg = agq.executeSingleResult();
            if (targetAg == null) {
                throw new IllegalArgumentException("Agent Group을 찾을 수 없습니다 (DBID=" + req.groupDbid + ").");
            }

            FolderIndex folderIdx = folderResolver.loadIndex(service);
            List<CustomerRecord> allCustomers = customerCatalog.loadAll();
            Set<String> allCustNamesLower = buildCustomerNamesLower(allCustomers);

            List<CfgFolder> agFolders = folderResolver.resolveCustomerAgentGroupFolders(folderIdx, cust);
            Set<Integer> agFolderDbids = collectDbids(agFolders);

            Map<String, CcpMappingOverrideDto> overrides = topologyService.loadOverrides();
            CcpMappingOverrideDto ov = overrides.get(cust.name);
            Set<String> overrideNamesLower = new HashSet<>();
            if (ov != null && ov.agentGroups != null) {
                for (String g : ov.agentGroups) {
                    if (g != null && !g.trim().isEmpty()) {
                        overrideNamesLower.add(g.trim().toLowerCase(Locale.ROOT));
                    }
                }
            }

            if (!isGroupOwnedByCustomer(targetAg, cust, agFolderDbids, overrideNamesLower, allCustomers, folderIdx)) {
                throw new AccessDeniedException("선택한 Agent Group은 '" + cust.name + "' 센터 소속이 아닙니다.");
            }

            String vagReason = detectVirtualGroupReason(targetAg);
            if (!vagReason.isEmpty()) {
                throw new IllegalStateException("Virtual Agent Group에는 정적 상담사(Shortcut)를 배정할 수 없습니다 (" + vagReason + ").");
            }

            CfgPersonQuery pq = new CfgPersonQuery(service);
            pq.setTenantDbid(sessionManager.getTenantDbid());
            Collection<CfgPerson> allPersons = pq.execute();
            Map<Integer, CfgPerson> personByDbid = new HashMap<>();
            if (allPersons != null) {
                for (CfgPerson p : allPersons) {
                    if (p.getDBID() != null) personByDbid.put(p.getDBID(), p);
                }
            }

            List<CfgFolder> pFolders = folderResolver.resolveCustomerPersonsFolders(folderIdx, cust, allCustNamesLower);
            Set<Integer> pFolderDbids = collectDbids(pFolders);

            // Enforce all Person-level rules before mutating Config Server
            for (Integer pid : reqAdds) {
                CfgPerson p = personByDbid.get(pid);
                if (p == null) {
                    throw new IllegalArgumentException("배정 대상 Person을 찾을 수 없습니다 (DBID=" + pid + ").");
                }
                if (p.getIsAgent() != CfgFlag.CFGTrue) {
                    throw new IllegalStateException(
                            "IsAgent가 꺼져 있는 Non-Agent 계정은 Agent Group에 배정할 수 없습니다: " + formatPersonLabel(p));
                }
                if (!canCrossCenter) {
                    Integer pfid = p.getFolderId();
                    if (pfid == null || !pFolderDbids.contains(pfid)) {
                        throw new AccessDeniedException(
                                "타 센터 상담사('" + formatPersonLabel(p) + "')는 관리자/운영자 계정만 배정할 수 있습니다.");
                    }
                }
            }

            Set<Integer> currentDbids = new LinkedHashSet<>();
            if (targetAg.getAgentDBIDs() != null) {
                for (Integer pid : targetAg.getAgentDBIDs()) {
                    if (pid != null && pid > 0) currentDbids.add(pid);
                }
            }

            List<Integer> actualAdded = new ArrayList<>();
            for (Integer pid : reqAdds) {
                if (currentDbids.add(pid)) actualAdded.add(pid);
            }
            List<Integer> actualRemoved = new ArrayList<>();
            for (Integer pid : reqRemoves) {
                if (currentDbids.remove(pid)) actualRemoved.add(pid);
            }

            String gName = groupName(targetAg);
            String gPath = resolvePath(targetAg.getObjectPath(), targetAg.getFolderId(), folderIdx);

            if (!actualAdded.isEmpty() || !actualRemoved.isEmpty()) {
                snapshotService.captureCheckpointIfConnected("Agent Group 배정 전 (" + cust.name + " / " + gName + ")");
                targetAg.setAgentDBIDs(new ArrayList<>(currentDbids));
                targetAg.save();

                List<String> addedLabels = toLabels(actualAdded, personByDbid);
                List<String> removedLabels = toLabels(actualRemoved, personByDbid);

                Map<String, Object> meta = new LinkedHashMap<>();
                meta.put("groupDbid", req.groupDbid);
                meta.put("addedAgents", addedLabels);
                meta.put("removedAgents", removedLabels);
                meta.put("totalMembers", currentDbids.size());

                StringBuilder detail = new StringBuilder();
                if (!addedLabels.isEmpty()) detail.append("+추가(").append(addedLabels.size()).append("): ").append(String.join(", ", addedLabels));
                if (!removedLabels.isEmpty()) {
                    if (detail.length() > 0) detail.append(" | ");
                    detail.append("-해제(").append(removedLabels.size()).append("): ").append(String.join(", ", removedLabels));
                }

                auditService.recordWithOperator(
                        auditService.currentUsername(),
                        "UPDATE",
                        "Config",
                        "Agent Group",
                        gName,
                        cust.name,
                        gPath,
                        detail.toString(),
                        meta);

                catalogLoader.invalidateCache();
                try {
                    ccpSubscriptionService.refreshTopologyAndSyncTier1();
                } catch (Exception ex) {
                    log.debug("Post-assign CCP topology refresh skipped/failed: {}", ex.getMessage());
                }

                AgentGroupAssignResponse resp = new AgentGroupAssignResponse();
                resp.customer = cust.name;
                resp.groupDbid = req.groupDbid;
                resp.groupName = gName;
                resp.addedCount = actualAdded.size();
                resp.removedCount = actualRemoved.size();
                resp.totalMemberCount = currentDbids.size();
                resp.memberPersonDbids.addAll(currentDbids);
                resp.addedLabels.addAll(addedLabels);
                resp.removedLabels.addAll(removedLabels);
                resp.message = String.format(Locale.ROOT, "'%s' 저장 완료 (+%d명 / -%d명 · 총 %d명)",
                        gName, resp.addedCount, resp.removedCount, resp.totalMemberCount);
                resp.elapsedSeconds = round2((System.nanoTime() - startNs) / 1_000_000_000.0);
                return resp;
            }

            AgentGroupAssignResponse resp = new AgentGroupAssignResponse();
            resp.customer = cust.name;
            resp.groupDbid = req.groupDbid;
            resp.groupName = gName;
            resp.totalMemberCount = currentDbids.size();
            resp.memberPersonDbids.addAll(currentDbids);
            resp.message = "변경 사항이 없습니다.";
            resp.elapsedSeconds = round2((System.nanoTime() - startNs) / 1_000_000_000.0);
            return resp;
        }
    }

    private static boolean canIncludeOtherCenters(UserScope scope) {
        if (scope == null || !scope.isUnrestricted()) return false;
        return "ADMIN".equalsIgnoreCase(scope.role) || "OPERATOR".equalsIgnoreCase(scope.role);
    }

    private CustomerRecord requireCustomer(String customerName) {
        if (customerName == null || customerName.trim().isEmpty()) {
            throw new IllegalArgumentException("센터를 선택하세요.");
        }
        CustomerRecord cust = customerCatalog.findByName(customerName);
        if (cust == null) {
            throw new IllegalArgumentException("선택한 센터('" + customerName + "')를 찾을 수 없습니다.");
        }
        return cust;
    }

    private static boolean isGroupOwnedByCustomer(
            CfgAgentGroup ag,
            CustomerRecord cust,
            Set<Integer> agFolderDbids,
            Set<String> overrideNamesLower,
            List<CustomerRecord> allCustomers,
            FolderIndex folderIdx) {
        if (ag == null || cust == null) return false;
        if (ag.getFolderId() != null && agFolderDbids.contains(ag.getFolderId())) {
            return true;
        }
        String agName = groupName(ag);
        if (agName.isEmpty()) return false;
        String agLower = agName.toLowerCase(Locale.ROOT);
        if (overrideNamesLower != null && overrideNamesLower.contains(agLower)) {
            return true;
        }

        // Test center fallback for root Agent Groups folder items starting with "test"
        if (cust.name != null && cust.name.contains("__TEST__")) {
            String path = resolvePath(ag.getObjectPath(), ag.getFolderId(), folderIdx);
            if ("Configuration > Environment > Agent Groups".equals(path) && agLower.startsWith("test")) {
                return true;
            }
        }

        // Prefix match (only if another customer name isn't a strictly longer exact prefix)
        String normAg = CmFolderResolver.normalizeLoose(agName);
        String normCust = CmFolderResolver.normalizeLoose(cust.name);
        if (normCust.length() >= 2 && (normAg.equals(normCust)
                || agLower.startsWith(cust.name.trim().toLowerCase(Locale.ROOT) + "_")
                || agLower.startsWith(cust.name.trim().toLowerCase(Locale.ROOT) + "-")
                || agLower.startsWith(cust.name.trim().toLowerCase(Locale.ROOT) + " "))) {
            int myLen = normCust.length();
            for (CustomerRecord other : allCustomers) {
                if (other == null || other.name == null || other.name.equalsIgnoreCase(cust.name)) continue;
                String normOther = CmFolderResolver.normalizeLoose(other.name);
                if (normOther.length() > myLen && normAg.startsWith(normOther)) {
                    return false;
                }
            }
            return true;
        }
        return false;
    }

    private static String detectVirtualGroupReason(CfgAgentGroup ag) {
        if (ag == null || ag.getGroupInfo() == null) return "";
        KeyValueCollection kv = ag.getGroupInfo().getUserProperties();
        if (kv == null || kv.size() == 0) return "";
        for (Object o : kv) {
            if (!(o instanceof KeyValuePair)) continue;
            KeyValuePair pair = (KeyValuePair) o;
            String key = pair.getStringKey() != null ? pair.getStringKey().trim().toLowerCase(Locale.ROOT) : "";
            if (!"virtual".equals(key)) continue;
            Object val = pair.getValue();
            if (val instanceof KeyValueCollection) {
                KeyValueCollection sub = (KeyValueCollection) val;
                for (Object so : sub) {
                    if (so instanceof KeyValuePair) {
                        KeyValuePair sp = (KeyValuePair) so;
                        String sk = sp.getStringKey() != null ? sp.getStringKey().trim().toLowerCase(Locale.ROOT) : "";
                        String sv = sp.getValueAsString() != null ? sp.getValueAsString().trim() : "";
                        if (("script".equals(sk) || "vgsl".equals(sk)) && !sv.isEmpty()) {
                            return "VGSL: " + sv;
                        }
                    }
                }
                if (sub.size() > 0) return "Virtual Annex 스크립트";
            } else if (pair.getValueAsString() != null && !pair.getValueAsString().trim().isEmpty()) {
                return "Virtual: " + pair.getValueAsString().trim();
            }
        }
        return "";
    }

    private static AgentGroupPersonItemDto toPersonDto(
            CfgPerson p, LoadedCatalog cat, String customerName, boolean crossCenter, int groupCount) {
        AgentGroupPersonItemDto dto = new AgentGroupPersonItemDto();
        dto.dbid = p.getDBID() != null ? p.getDBID() : 0;
        dto.employeeId = safe(p.getEmployeeID());
        dto.userName = safe(p.getUserName());
        dto.firstName = safe(p.getFirstName());
        dto.lastName = safe(p.getLastName());
        dto.displayName = buildDisplayName(dto.firstName, dto.lastName, dto.userName, dto.employeeId);
        dto.isAgent = (p.getIsAgent() == CfgFlag.CFGTrue);
        dto.enabled = (p.getState() == null || p.getState() == CfgObjectState.CFGEnabled);
        dto.folderPath = cat.resolveFolderDisplayPath(p.getObjectPath(), p.getFolderId());
        dto.customerName = safe(customerName);
        dto.crossCenter = crossCenter;
        dto.groupCount = groupCount;

        if (p.getAgentInfo() != null && p.getAgentInfo().getAgentLogins() != null) {
            List<String> logins = new ArrayList<>();
            for (CfgAgentLoginInfo ali : p.getAgentInfo().getAgentLogins()) {
                Integer lDbid = ali.getAgentLoginDBID();
                if (lDbid != null && lDbid > 0) {
                    CfgAgentLogin al = cat.loginByDbid.get(lDbid);
                    if (al != null && al.getLoginCode() != null && !al.getLoginCode().trim().isEmpty()) {
                        logins.add(al.getLoginCode().trim());
                    }
                }
            }
            dto.agentLogin = String.join(", ", logins);
        }
        return dto;
    }

    private static String buildDisplayName(String fn, String ln, String un, String eid) {
        if (!fn.isEmpty() && !ln.isEmpty()) {
            // If lastName looks like center prefix (>= 3 chars) and firstName already looks like Korean name, keep concise
            if (ln.length() >= 3 && fn.length() >= 2) {
                return fn;
            }
            return (ln + fn).trim();
        }
        if (!fn.isEmpty()) return fn;
        if (!ln.isEmpty()) return ln;
        if (!un.isEmpty()) return un;
        return eid;
    }

    private static String formatPersonLabel(CfgPerson p) {
        if (p == null) return "";
        String dn = buildDisplayName(safe(p.getFirstName()), safe(p.getLastName()), safe(p.getUserName()), safe(p.getEmployeeID()));
        String eid = safe(p.getEmployeeID());
        return eid.isEmpty() || eid.equals(dn) ? dn : (dn + "(" + eid + ")");
    }

    private static List<String> toLabels(List<Integer> dbids, Map<Integer, CfgPerson> byDbid) {
        List<String> out = new ArrayList<>(dbids.size());
        for (Integer id : dbids) {
            CfgPerson p = byDbid.get(id);
            out.add(p != null ? formatPersonLabel(p) : ("DBID#" + id));
        }
        return out;
    }

    private static Set<String> buildCustomerNamesLower(List<CustomerRecord> customers) {
        Set<String> out = new HashSet<>();
        if (customers != null) {
            for (CustomerRecord c : customers) {
                if (c != null && c.name != null && !c.name.trim().isEmpty()) {
                    out.add(c.name.trim().toLowerCase(Locale.ROOT));
                }
            }
        }
        return out;
    }

    private static Set<Integer> collectDbids(List<CfgFolder> folders) {
        Set<Integer> ids = new HashSet<>();
        if (folders != null) {
            for (CfgFolder f : folders) {
                if (f != null && f.getDBID() != null) ids.add(f.getDBID());
            }
        }
        return ids;
    }

    private static Set<Integer> sanitizeDbids(List<Integer> raw) {
        Set<Integer> out = new LinkedHashSet<>();
        if (raw != null) {
            for (Integer id : raw) {
                if (id != null && id > 0) out.add(id);
            }
        }
        return out;
    }

    private static void sortPersons(List<AgentGroupPersonItemDto> list) {
        list.sort(Comparator
                .comparing((AgentGroupPersonItemDto p) -> !p.isAgent)
                .thenComparing(p -> p.displayName, String.CASE_INSENSITIVE_ORDER)
                .thenComparing(p -> p.employeeId, String.CASE_INSENSITIVE_ORDER));
    }

    private static String groupName(CfgAgentGroup ag) {
        return (ag != null && ag.getGroupInfo() != null) ? safe(ag.getGroupInfo().getName()) : "";
    }

    private static String resolvePath(String objectPath, Integer folderDbid, FolderIndex folderIdx) {
        if (folderDbid != null && folderDbid > 0 && folderIdx != null) {
            String p = folderIdx.resolveDisplayPath(folderDbid);
            if (!p.isEmpty()) return p;
        }
        return CmFolderResolver.toDisplayPath(objectPath);
    }

    private static String safe(String s) { return s == null ? "" : s.trim(); }
    private static double round2(double v) { return Math.round(v * 100.0) / 100.0; }
}
