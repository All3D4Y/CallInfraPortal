package com.gcti.portal.service;

import com.gcti.portal.dto.ApDtos.ApAgentDto;
import com.gcti.portal.dto.ApDtos.ApBatchDeleteRequest;
import com.gcti.portal.dto.ApDtos.ApBatchDeleteResponse;
import com.gcti.portal.dto.ApDtos.ApContextResponse;
import com.gcti.portal.dto.ApDtos.ApCtiDto;
import com.gcti.portal.dto.BatchDtos.BatchActionResponse;
import com.gcti.portal.dto.BatchDtos.BatchCheckResponse;
import com.gcti.portal.dto.BatchDtos.BatchRequest;
import com.gcti.portal.dto.BatchDtos.CmFindResultItem;
import com.gcti.portal.dto.MediaDtos.MediaBatchActionResponse;
import com.gcti.portal.dto.MediaDtos.RecseeChannelDto;
import com.gcti.portal.dto.MediaDtos.RecseeDeleteRequest;
import com.gcti.portal.dto.MediaDtos.SttAccountDeleteRequest;
import com.gcti.portal.dto.MediaDtos.SttAccountDto;
import com.gcti.portal.dto.MediaDtos.SttChannelDeleteRequest;
import com.gcti.portal.dto.MediaDtos.UnifiedConfigMatchSummary;
import com.gcti.portal.dto.MediaDtos.UnifiedDeleteExecuteRequest;
import com.gcti.portal.dto.MediaDtos.UnifiedDeleteExecuteResponse;
import com.gcti.portal.dto.MediaDtos.UnifiedDeleteScanRequest;
import com.gcti.portal.dto.MediaDtos.UnifiedDeleteScanResponse;
import com.gcti.portal.dto.MediaDtos.UnifiedLayerResult;
import com.gcti.portal.dto.OxeExtendedDtos.OxeCheckRequest;
import com.gcti.portal.dto.OxeExtendedDtos.OxeCheckResponse;
import com.gcti.portal.dto.OxeExtendedDtos.OxeExecuteRequest;
import com.gcti.portal.dto.OxeExtendedDtos.OxeExecuteResponse;
import com.gcti.portal.dto.OxeExtendedDtos.OxeSshStatusResponse;
import com.gcti.portal.dto.PersonDtos.PersonDeleteSummary;
import com.gcti.portal.dto.PersonDtos.PersonManageActionRequest;
import com.gcti.portal.dto.PersonDtos.PersonManageItemDto;
import com.gcti.portal.dto.PersonDtos.PersonManageListResponse;
import com.gcti.portal.service.RecseeService.CollectionWrapper;
import com.gcti.portal.service.VoistoreSttService.ScanMatchBundle;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.springframework.stereotype.Service;

/**
 * Way 1 통합 프로비저닝 오케스트레이션 서비스:
 * 역순(3. 녹취·STT -> 2. Person·AP[추후] -> 1. Config·OXE) 사전 스캔 및 단계별 안전 삭제 실행.
 */
@Service
public class UnifiedProvisionService {

    private final RecseeService recseeService;
    private final VoistoreSttService sttService;
    private final PersonProvisionService personProvisionService;
    private final ApProvisionService apService;
    private final BatchProvisionService batchProvisionService;
    private final OxeSshService oxeSshService;
    private final AuditService auditService;
    private final RbacAndPrefsService rbac;
    private final SnapshotService snapshotService;

    public UnifiedProvisionService(
            RecseeService recseeService,
            VoistoreSttService sttService,
            PersonProvisionService personProvisionService,
            ApProvisionService apService,
            BatchProvisionService batchProvisionService,
            OxeSshService oxeSshService,
            AuditService auditService,
            RbacAndPrefsService rbac,
            SnapshotService snapshotService) {
        this.recseeService = recseeService;
        this.sttService = sttService;
        this.personProvisionService = personProvisionService;
        this.apService = apService;
        this.batchProvisionService = batchProvisionService;
        this.oxeSshService = oxeSshService;
        this.auditService = auditService;
        this.rbac = rbac;
        this.snapshotService = snapshotService;
    }

    public UnifiedDeleteScanResponse scanUnifiedDelete(UnifiedDeleteScanRequest req) {
        long startNs = System.nanoTime();
        UnifiedDeleteScanResponse resp = new UnifiedDeleteScanResponse();
        String customer = req != null ? str(req.customerName) : "";
        resp.customer = customer;

        List<String> dnList = parseSpecSafe(req != null ? req.dnSpec : null);
        List<String> ctiList = parseSpecSafe(req != null ? req.ctiSpec : null);
        List<String> empIds = splitTokens(req != null ? req.employeeIdsRaw : null);
        List<String> userNames = splitTokens(req != null ? req.userNamesRaw : null);

        if (dnList.isEmpty() && ctiList.isEmpty() && empIds.isEmpty() && userNames.isEmpty()) {
            throw new IllegalArgumentException("삭제 대상을 조회할 내선(DN), CTI ID, 사번(Employee ID) 또는 User ID를 입력하세요.");
        }
        resp.dnList = dnList;
        resp.ctiList = ctiList;

        // Layer 3A: Recsee Scan
        if (!dnList.isEmpty()) {
            try {
                RecseeService.RecseeConfig rcfg = recseeService.loadConfig();
                if (rcfg.enabled && rcfg.configured) {
                    resp.recseeChannels = recseeService.findChannelsByExts(new CollectionWrapper(dnList));
                } else {
                    resp.warnings.add("Recsee 녹취 연동이 미설정/비활성 상태라 녹취 채널 조회를 건너뛰었습니다.");
                }
            } catch (Exception ex) {
                resp.warnings.add("Recsee 조회 오류 (삭제 전 확인 필요): " + ex.getMessage());
            }
        }

        // Layer 3B: Voistore STT Scan (first pass)
        Map<String, SttAccountDto> sttAccountByNum = new LinkedHashMap<>();
        try {
            VoistoreSttService.SttConfig scfg = sttService.loadConfig();
            if (scfg.enabled && scfg.configured) {
                ScanMatchBundle firstStt = sttService.findMatches(dnList, ctiList, empIds, userNames);
                resp.sttChannels = firstStt.channels;
                for (SttAccountDto a : firstStt.accounts) {
                    sttAccountByNum.put(a.userNum, a);
                }
            } else {
                resp.warnings.add("Voistore STT 연동이 미설정/비활성 상태라 STT 채널·계정 조회를 건너뛰었습니다.");
            }
        } catch (Exception ex) {
            resp.warnings.add("Voistore STT 조회 오류 (삭제 전 확인 필요): " + ex.getMessage());
        }

        // Collect discovered IDs/CTIs to improve Genesys Person matching
        Set<String> ctiMatchSet = new LinkedHashSet<>(ctiList);
        Set<String> empMatchLower = new LinkedHashSet<>();
        for (String e : empIds) empMatchLower.add(e.toLowerCase(Locale.ROOT));
        Set<String> userMatchLower = new LinkedHashSet<>();
        for (String u : userNames) userMatchLower.add(u.toLowerCase(Locale.ROOT));
        for (SttAccountDto sa : sttAccountByNum.values()) {
            if (!sa.ctiId.isEmpty()) ctiMatchSet.add(sa.ctiId);
            if (!sa.userId.isEmpty()) empMatchLower.add(sa.userId.toLowerCase(Locale.ROOT));
            if (!sa.userName.isEmpty()) userMatchLower.add(sa.userName.toLowerCase(Locale.ROOT));
        }

        // Layer 2: Genesys Person Scan
        if (!customer.isEmpty()) {
            try {
                PersonManageListResponse pmList = personProvisionService.listPersonsInFolder(customer);
                List<String> newEmpIds = new ArrayList<>();
                List<String> newUserNames = new ArrayList<>();
                for (PersonManageItemDto p : pmList.items) {
                    boolean loginMatch = false;
                    if (p.agentLogins != null) {
                        for (String al : p.agentLogins) {
                            if (ctiMatchSet.contains(al)) {
                                loginMatch = true;
                                break;
                            }
                        }
                    }
                    boolean empMatch = !str(p.employeeId).isEmpty() && empMatchLower.contains(str(p.employeeId).toLowerCase(Locale.ROOT));
                    boolean userMatch = (!str(p.userName).isEmpty() && userMatchLower.contains(str(p.userName).toLowerCase(Locale.ROOT)))
                            || (!str(p.firstName).isEmpty() && userMatchLower.contains(str(p.firstName).toLowerCase(Locale.ROOT)));
                    if (loginMatch || empMatch || userMatch) {
                        resp.persons.add(p);
                        if (!str(p.employeeId).isEmpty()) newEmpIds.add(str(p.employeeId));
                        if (!str(p.userName).isEmpty()) newUserNames.add(str(p.userName));
                    }
                }
                // Second STT pass if matched Persons revealed additional Employee IDs / User IDs
                if (!newEmpIds.isEmpty() || !newUserNames.isEmpty()) {
                    try {
                        VoistoreSttService.SttConfig scfg = sttService.loadConfig();
                        if (scfg.enabled && scfg.configured) {
                            ScanMatchBundle extraStt = sttService.findMatches(Collections.emptyList(), Collections.emptyList(), newEmpIds, newUserNames);
                            for (SttAccountDto a : extraStt.accounts) {
                                sttAccountByNum.putIfAbsent(a.userNum, a);
                            }
                        }
                    } catch (Exception ignored) {
                    }
                }
            } catch (Exception ex) {
                resp.warnings.add("Genesys Person 조회 오류: " + ex.getMessage());
            }
        } else {
            resp.warnings.add("센터를 선택하지 않아 Genesys Person 폴더 검색을 건너뛰었습니다.");
        }
        resp.sttAccounts = new ArrayList<>(sttAccountByNum.values());

        // Layer 2B: LBUcess Omni AP Scan (Agents + CTI Management)
        if (!customer.isEmpty()) {
            if (!rbac.hasPermission("ap.read")) {
                resp.apSupported = false;
                resp.apNote = "AP 정보 접근 권한(ap.read)이 없습니다.";
            } else {
            boolean centerScopedManager = rbac.isCurrentUserCenterScoped();
            try {
                ApContextResponse apCtx = apService.loadContext(customer, "");
                if (apCtx.supported && apCtx.ok) {
                    resp.apSupported = true;
                    resp.apNote = apCtx.webUrl + " 연동 확인";
                    Set<String> allEmpUserLower = new LinkedHashSet<>(empMatchLower);
                    allEmpUserLower.addAll(userMatchLower);
                    for (PersonManageItemDto p : resp.persons) {
                        if (!str(p.employeeId).isEmpty()) allEmpUserLower.add(str(p.employeeId).toLowerCase(Locale.ROOT));
                        if (!str(p.userName).isEmpty()) allEmpUserLower.add(str(p.userName).toLowerCase(Locale.ROOT));
                    }
                    Set<String> dnMatchSet = new LinkedHashSet<>(dnList);
                    Set<String> apCtiSearchSet = new LinkedHashSet<>(ctiMatchSet);
                    for (PersonManageItemDto p : resp.persons) {
                        if (p.agentLogins != null) apCtiSearchSet.addAll(p.agentLogins);
                    }

                    for (ApAgentDto ag : apCtx.existingAgents) {
                        if (centerScopedManager && ApProvisionService.isSystemAdminApAccount(ag)) {
                            continue;
                        }
                        String aidLower = str(ag.agentId).toLowerCase(Locale.ROOT);
                        boolean idMatch = !aidLower.isEmpty() && allEmpUserLower.contains(aidLower);
                        boolean ctiMatch = !str(ag.agentCtiId).isEmpty() && apCtiSearchSet.contains(str(ag.agentCtiId));
                        String dn = str(ag.agentDN);
                        boolean dnMatch = !dn.isEmpty() && !"00000".equals(dn) && !"000000".equals(dn) && dnMatchSet.contains(dn);
                        if (idMatch || ctiMatch || dnMatch) {
                            resp.apAgents.add(ag);
                            if (!str(ag.agentCtiId).isEmpty()) apCtiSearchSet.add(str(ag.agentCtiId));
                        }
                    }
                    for (ApCtiDto c : apCtx.existingCtis) {
                        if (!str(c.ctiId).isEmpty() && apCtiSearchSet.contains(str(c.ctiId))) {
                            resp.apCtis.add(c);
                        }
                    }
                } else {
                    resp.apSupported = false;
                    resp.apNote = !str(apCtx.skipReason).isEmpty() ? apCtx.skipReason : "AP 연동 제외 또는 미설정 센터";
                }
            } catch (Exception ex) {
                resp.apSupported = false;
                resp.apNote = "AP 조회 오류: " + ex.getMessage();
                resp.warnings.add("AP 조회 오류: " + ex.getMessage());
            }
            }
        }

        // Layer 1A: Genesys Config Scan
        if (!dnList.isEmpty() || !ctiList.isEmpty()) {
            try {
                BatchRequest br = new BatchRequest();
                br.customerName = customer;
                br.dnSpec = String.join(" ", dnList);
                br.ctiSpec = String.join(" ", ctiList);
                br.doAgentDn = !dnList.isEmpty();
                br.doPlace = !dnList.isEmpty();
                br.doAgentLogin = !ctiList.isEmpty();
                br.doAcdPosition = !ctiList.isEmpty();
                BatchCheckResponse cr = batchProvisionService.check(br);
                UnifiedConfigMatchSummary summary = new UnifiedConfigMatchSummary();
                summary.foldersOk = cr.foldersOk;
                Set<String> matchedDns = new LinkedHashSet<>();
                Set<String> matchedCtis = new LinkedHashSet<>();
                for (CmFindResultItem item : cr.findResults) {
                    if (item.count <= 0) continue;
                    if ("Agent DN".equals(item.category)) {
                        summary.agentDnCount += item.count;
                        matchedDns.add(item.name);
                    } else if ("Place".equals(item.category)) {
                        summary.placeCount += item.count;
                    } else if ("Agent Login".equals(item.category)) {
                        summary.agentLoginCount += item.count;
                        matchedCtis.add(item.name);
                    } else if ("ACD Position (DN)".equals(item.category)) {
                        summary.acdPositionCount += item.count;
                        matchedCtis.add(item.name);
                    }
                }
                summary.matchedDns = new ArrayList<>(matchedDns);
                summary.matchedCtis = new ArrayList<>(matchedCtis);
                resp.genesysConfig = summary;
            } catch (Exception ex) {
                resp.warnings.add("Genesys Config 검색 오류: " + ex.getMessage());
            }
        }

        // Layer 1B: OXE PBX Check
        OxeSshStatusResponse oxeStatus = oxeSshService.getStatus();
        resp.oxeSshEnabled = oxeStatus.sshEnabled && oxeStatus.sshConfigured;
        if (req != null && req.includeOxeCheck && (!dnList.isEmpty() || !ctiList.isEmpty())) {
            if (resp.oxeSshEnabled) {
                try {
                    OxeCheckRequest checkReq = new OxeCheckRequest();
                    checkReq.dnRaw = String.join(" ", dnList);
                    checkReq.ctiRaw = String.join(" ", ctiList);
                    OxeCheckResponse oxeRes = oxeSshService.checkPbx(checkReq);
                    if (oxeRes.ok) {
                        resp.oxeItems = oxeRes.items;
                    } else if (!str(oxeRes.error).isEmpty()) {
                        resp.warnings.add("OXE 교환기 조회 실패: " + oxeRes.error);
                    }
                } catch (Exception ex) {
                    resp.warnings.add("OXE 교환기 조회 오류: " + ex.getMessage());
                }
            } else {
                resp.warnings.add("OXE SSH 자동 연동이 비활성화되어 교환기 실시간 존재 확인을 건너뛰었습니다.");
            }
        }

        resp.elapsedSeconds = round2((System.nanoTime() - startNs) / 1_000_000_000.0);
        return resp;
    }

    public UnifiedDeleteExecuteResponse executeUnifiedDelete(UnifiedDeleteExecuteRequest req) {
        long startNs = System.nanoTime();
        if (req == null) {
            throw new IllegalArgumentException("삭제 실행 요청이 비어 있습니다.");
        }

        try (SnapshotService.AutoCheckpointScope ckptScope = snapshotService.beginMutationBatch()) {
            UnifiedDeleteExecuteResponse resp = new UnifiedDeleteExecuteResponse();
            resp.customer = str(req.customerName);
        boolean continueOnErr = req.continueOnLayerError;
        resp.logs.add("[통합 역순 삭제 시작] 3단계(녹취·STT) -> 2단계(Person·AP[추후]) -> 1단계(Config·OXE)");

        // ==================== LAYER 3: Recsee + Voistore STT ====================
        UnifiedLayerResult layer3 = new UnifiedLayerResult();
        layer3.layer = 3;
        layer3.stepName = "3단계 · 녹취(Recsee) 및 STT(채널/계정)";
        boolean anyLayer3 = (req.doRecsee && req.recseeItems != null && !req.recseeItems.isEmpty())
                || (req.doSttChannel && req.sttChannelExts != null && !req.sttChannelExts.isEmpty())
                || (req.doSttAccount && req.sttAccountUserNums != null && !req.sttAccountUserNums.isEmpty());

        if (!anyLayer3) {
            layer3.status = "SKIPPED";
            layer3.logs.add("선택된 녹취 · STT 삭제 대상 없음");
        } else {
            boolean l3HasErr = false;
            if (req.doRecsee && req.recseeItems != null && !req.recseeItems.isEmpty()) {
                try {
                    RecseeDeleteRequest rReq = new RecseeDeleteRequest();
                    rReq.items = req.recseeItems;
                    MediaBatchActionResponse rRes = recseeService.deleteChannels(rReq);
                    layer3.deletedCount += rRes.successCount;
                    layer3.skippedCount += rRes.skippedCount;
                    layer3.failedCount += rRes.failedCount;
                    layer3.logs.addAll(rRes.logs);
                    if (!rRes.ok || rRes.failedCount > 0) l3HasErr = true;
                } catch (Exception ex) {
                    l3HasErr = true;
                    layer3.failedCount++;
                    layer3.error = appendErr(layer3.error, "Recsee: " + ex.getMessage());
                    layer3.logs.add("[Recsee 삭제 오류] " + ex.getMessage());
                }
            }
            if (req.doSttChannel && req.sttChannelExts != null && !req.sttChannelExts.isEmpty()) {
                try {
                    SttChannelDeleteRequest scReq = new SttChannelDeleteRequest();
                    scReq.recId = req.sttRecId;
                    scReq.exts = req.sttChannelExts;
                    MediaBatchActionResponse scRes = sttService.deleteChannels(scReq);
                    layer3.deletedCount += scRes.successCount;
                    layer3.skippedCount += scRes.skippedCount;
                    layer3.failedCount += scRes.failedCount;
                    layer3.logs.addAll(scRes.logs);
                    if (!scRes.ok || scRes.failedCount > 0) l3HasErr = true;
                } catch (Exception ex) {
                    l3HasErr = true;
                    layer3.failedCount++;
                    layer3.error = appendErr(layer3.error, "STT 채널: " + ex.getMessage());
                    layer3.logs.add("[STT 채널 삭제 오류] " + ex.getMessage());
                }
            }
            if (req.doSttAccount && req.sttAccountUserNums != null && !req.sttAccountUserNums.isEmpty()) {
                try {
                    SttAccountDeleteRequest saReq = new SttAccountDeleteRequest();
                    saReq.userNums = req.sttAccountUserNums;
                    MediaBatchActionResponse saRes = sttService.deleteAccounts(saReq);
                    layer3.deletedCount += saRes.successCount;
                    layer3.skippedCount += saRes.skippedCount;
                    layer3.failedCount += saRes.failedCount;
                    layer3.logs.addAll(saRes.logs);
                    if (!saRes.ok || saRes.failedCount > 0) l3HasErr = true;
                } catch (Exception ex) {
                    l3HasErr = true;
                    layer3.failedCount++;
                    layer3.error = appendErr(layer3.error, "STT 계정: " + ex.getMessage());
                    layer3.logs.add("[STT 계정 삭제 오류] " + ex.getMessage());
                }
            }
            layer3.status = l3HasErr ? (layer3.deletedCount > 0 ? "PARTIAL" : "FAILED") : "SUCCESS";
            if (l3HasErr) resp.ok = false;
        }
        resp.layers.add(layer3);
        resp.logs.addAll(layer3.logs);

        if ("FAILED".equals(layer3.status) && !continueOnErr) {
            resp.haltedAtLayer = 3;
            resp.logs.add("[안전 중단] 3단계(녹취·STT) 삭제 실패로 하위 2단계·1단계 삭제를 중단했습니다.");
            return finishAuditAndReturn(resp, startNs);
        }

        // ==================== LAYER 2: AP Accounts + Genesys Person + AP CTI ====================
        UnifiedLayerResult layer2 = new UnifiedLayerResult();
        layer2.layer = 2;
        layer2.stepName = "2단계 · AP 계정 · Genesys Person";
        boolean hasApAgents = req.doApAgents && req.apAgentIds != null && !req.apAgentIds.isEmpty();
        boolean hasApCtis = req.doApCtis && req.apCtiTargets != null && !req.apCtiTargets.isEmpty();
        boolean hasPersons = req.doPerson && req.personTargets != null && !req.personTargets.isEmpty();

        if (!hasApAgents && !hasPersons && !hasApCtis) {
            layer2.status = "SKIPPED";
            layer2.logs.add("선택된 AP 계정 · Genesys Person 삭제 대상 없음");
        } else {
            boolean l2Err = false;
            // 2-B-1: Delete AP accounts BEFORE deleting Person / AP CTIs
            if (hasApAgents) {
                try {
                    ApBatchDeleteRequest apDel = new ApBatchDeleteRequest();
                    apDel.customerName = req.customerName;
                    apDel.agentIds = req.apAgentIds;
                    ApBatchDeleteResponse apRes = apService.batchDelete(apDel);
                    layer2.deletedCount += apRes.deletedCount;
                    layer2.failedCount += apRes.failedCount;
                    layer2.logs.addAll(apRes.logs);
                    if (!apRes.ok || apRes.failedCount > 0) l2Err = true;
                } catch (Exception ex) {
                    l2Err = true;
                    layer2.failedCount += req.apAgentIds.size();
                    layer2.error = appendErr(layer2.error, "AP 계정: " + ex.getMessage());
                    layer2.logs.add("[AP 계정 삭제 오류] " + ex.getMessage());
                }
            }
            // 2-A: Delete Genesys Persons
            if (hasPersons) {
                try {
                    PersonManageActionRequest pReq = new PersonManageActionRequest();
                    pReq.customerName = req.customerName;
                    pReq.manageItems = req.personTargets;
                    PersonDeleteSummary pRes = personProvisionService.deletePersons(pReq);
                    layer2.deletedCount += pRes.deletedItems.size();
                    layer2.skippedCount += pRes.skipped.size();
                    layer2.failedCount += pRes.failed.size();
                    layer2.logs.addAll(pRes.logs);
                    if (!pRes.failed.isEmpty()) l2Err = true;
                } catch (Exception ex) {
                    l2Err = true;
                    layer2.failedCount += req.personTargets.size();
                    layer2.error = appendErr(layer2.error, "Person: " + ex.getMessage());
                    layer2.logs.add("[Person 삭제 오류] " + ex.getMessage());
                }
            }
            // 2-B-2: Delete AP CTI management entries
            if (hasApCtis) {
                try {
                    ApBatchDeleteRequest apCtiDel = new ApBatchDeleteRequest();
                    apCtiDel.customerName = req.customerName;
                    apCtiDel.ctiTargets = req.apCtiTargets;
                    ApBatchDeleteResponse apRes = apService.batchDelete(apCtiDel);
                    layer2.deletedCount += apRes.ctiDeletedCount;
                    layer2.failedCount += apRes.failedCount;
                    layer2.logs.addAll(apRes.logs);
                    if (!apRes.ok || apRes.failedCount > 0) l2Err = true;
                } catch (Exception ex) {
                    l2Err = true;
                    layer2.failedCount += req.apCtiTargets.size();
                    layer2.error = appendErr(layer2.error, "AP CTI: " + ex.getMessage());
                    layer2.logs.add("[AP CTI 삭제 오류] " + ex.getMessage());
                }
            }
            layer2.status = l2Err ? (layer2.deletedCount > 0 ? "PARTIAL" : "FAILED") : "SUCCESS";
            if (l2Err) resp.ok = false;
        }
        resp.layers.add(layer2);
        resp.logs.addAll(layer2.logs);

        if ("FAILED".equals(layer2.status) && !continueOnErr) {
            resp.haltedAtLayer = 2;
            resp.logs.add("[안전 중단] 2단계(Person) 삭제 실패로 하위 1단계 Config·OXE 삭제를 중단했습니다.");
            return finishAuditAndReturn(resp, startNs);
        }

        // ==================== LAYER 1: Genesys Config + OXE ====================
        UnifiedLayerResult layer1 = new UnifiedLayerResult();
        layer1.layer = 1;
        layer1.stepName = "1단계 · Genesys Config (DN·Place·Login·ACD) 및 OXE 교환기";
        boolean hasNumbers = !str(req.dnSpec).isEmpty() || !str(req.ctiSpec).isEmpty();
        boolean anyLayer1 = hasNumbers && (req.doGenesysConfig || req.doOxe);

        if (!anyLayer1) {
            layer1.status = "SKIPPED";
            layer1.logs.add("선택된 Genesys Config / OXE 삭제 대상 없음");
        } else {
            boolean l1Err = false;
            if (req.doGenesysConfig) {
                try {
                    BatchRequest br = new BatchRequest();
                    br.customerName = req.customerName;
                    br.dnSpec = str(req.dnSpec);
                    br.ctiSpec = str(req.ctiSpec);
                    br.doAgentDn = req.doAgentDn && !str(req.dnSpec).isEmpty();
                    br.doPlace = req.doPlace && !str(req.dnSpec).isEmpty();
                    br.doAgentLogin = req.doAgentLogin && !str(req.ctiSpec).isEmpty();
                    br.doAcdPosition = req.doAcdPosition && !str(req.ctiSpec).isEmpty();
                    BatchActionResponse cmRes = batchProvisionService.delete(br);
                    layer1.deletedCount += cmRes.deletedCount;
                    layer1.skippedCount += cmRes.skippedCount;
                    layer1.failedCount += cmRes.failedCount;
                    layer1.logs.addAll(cmRes.logs);
                    if (!cmRes.ok || cmRes.failedCount > 0) l1Err = true;
                } catch (Exception ex) {
                    l1Err = true;
                    layer1.failedCount++;
                    layer1.error = appendErr(layer1.error, "Config: " + ex.getMessage());
                    layer1.logs.add("[Genesys Config 삭제 오류] " + ex.getMessage());
                }
            }
            if (req.doOxe) {
                try {
                    OxeExecuteRequest oReq = new OxeExecuteRequest();
                    oReq.mode = "delete";
                    oReq.customerName = str(req.customerName);
                    oReq.dnRaw = str(req.dnSpec);
                    oReq.ctiRaw = str(req.ctiSpec);
                    oReq.nodeNumber = req.oxeNodeNumber;
                    oReq.targetNode = req.oxeTargetNode;
                    OxeExecuteResponse oRes = oxeSshService.executeOxe(oReq);
                    if (oRes.ok) {
                        layer1.deletedCount += oRes.dnList.size() + oRes.ctiList.size();
                        layer1.logs.add("[OXE SSH 삭제 완료] " + oRes.nodeLabel + " / " + oRes.message);
                    } else {
                        l1Err = true;
                        layer1.failedCount++;
                        layer1.error = appendErr(layer1.error, "OXE: " + oRes.message);
                        layer1.logs.add("[OXE 삭제 실패/미실행] " + oRes.message);
                    }
                } catch (Exception ex) {
                    l1Err = true;
                    layer1.failedCount++;
                    layer1.error = appendErr(layer1.error, "OXE: " + ex.getMessage());
                    layer1.logs.add("[OXE 삭제 오류] " + ex.getMessage());
                }
            }
            layer1.status = l1Err ? (layer1.deletedCount > 0 ? "PARTIAL" : "FAILED") : "SUCCESS";
            if (l1Err) resp.ok = false;
        }
            resp.layers.add(layer1);
            resp.logs.addAll(layer1.logs);

            return finishAuditAndReturn(resp, startNs);
        }
    }

    private UnifiedDeleteExecuteResponse finishAuditAndReturn(UnifiedDeleteExecuteResponse resp, long startNs) {
        resp.elapsedSeconds = round2((System.nanoTime() - startNs) / 1_000_000_000.0);
        int totDel = 0;
        int totFail = 0;
        for (UnifiedLayerResult l : resp.layers) {
            totDel += l.deletedCount;
            totFail += l.failedCount;
        }
        auditService.recordSimple(
                resp.ok ? "DELETE" : "ERROR",
                "Unified",
                "CascadeDelete",
                resp.customer.isEmpty() ? "ALL" : resp.customer,
                resp.customer,
                "3->2->1",
                String.format(Locale.ROOT, "삭제 %d건 / 실패 %d건%s (%.1f초)",
                        totDel, totFail,
                        resp.haltedAtLayer != null ? (" / Layer " + resp.haltedAtLayer + " 중단") : "",
                        resp.elapsedSeconds));
        return resp;
    }

    private static List<String> parseSpecSafe(String spec) {
        String s = str(spec);
        if (s.isEmpty()) return Collections.emptyList();
        return NumberSpecParser.expand(s);
    }

    private static List<String> splitTokens(String raw) {
        String s = str(raw);
        if (s.isEmpty()) return Collections.emptyList();
        String[] parts = s.split("[,\\s\\r\\n]+");
        List<String> out = new ArrayList<>();
        Set<String> seen = new LinkedHashSet<>();
        for (String p : parts) {
            String t = p.trim();
            if (!t.isEmpty() && seen.add(t)) out.add(t);
        }
        return out;
    }

    private static String appendErr(String cur, String next) {
        return (cur == null || cur.isEmpty()) ? next : (cur + " | " + next);
    }

    private static String str(Object o) {
        return o == null ? "" : String.valueOf(o).trim();
    }

    private static double round2(double v) {
        return Math.round(v * 100.0) / 100.0;
    }
}
