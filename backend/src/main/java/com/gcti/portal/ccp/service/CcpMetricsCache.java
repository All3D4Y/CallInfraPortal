package com.gcti.portal.ccp.service;

import com.genesyslab.platform.commons.collections.KeyValueCollection;
import com.genesyslab.platform.commons.collections.KeyValuePair;
import com.genesyslab.platform.reporting.protocol.statserver.AgentStatus;
import com.genesyslab.platform.reporting.protocol.statserver.DnAction;
import com.genesyslab.platform.reporting.protocol.statserver.DnActionCollection;
import com.genesyslab.platform.reporting.protocol.statserver.DnActions;
import com.genesyslab.platform.reporting.protocol.statserver.DnStatus;
import com.genesyslab.platform.reporting.protocol.statserver.DnStatusesCollection;
import com.genesyslab.platform.reporting.protocol.statserver.IStatisticStatus;
import com.genesyslab.platform.reporting.protocol.statserver.PlaceStatus;
import com.genesyslab.platform.reporting.protocol.statserver.StatisticObjectType;
import com.genesyslab.platform.reporting.protocol.statserver.events.EventInfo;
import com.gcti.portal.ccp.config.CcpProperties;
import com.gcti.portal.ccp.dto.CcpDtos.CcpAgentMetricDto;
import com.gcti.portal.ccp.dto.CcpDtos.CcpCenterDetailDto;
import com.gcti.portal.ccp.dto.CcpDtos.CcpCenterSummaryDto;
import com.gcti.portal.ccp.dto.CcpDtos.CcpGlobalTotalsDto;
import com.gcti.portal.ccp.dto.CcpDtos.CcpQueueMetricDto;
import com.gcti.portal.ccp.dto.CcpDtos.CcpRawMetricSnapshot;
import com.gcti.portal.ccp.dto.CcpDtos.CcpSummaryResponse;
import com.gcti.portal.ccp.service.CcpTopologyService.AgentIdentity;
import com.gcti.portal.ccp.service.CcpTopologyService.CenterTopology;
import com.gcti.portal.ccp.service.CcpTopologyService.TopologySnapshot;
import com.gcti.portal.ccp.service.GenesysStatManager.StatEventListener;
import com.gcti.portal.ccp.service.GenesysStatManager.SubscriptionSpec;
import com.gcti.portal.dto.CommonDtos.StatServerHealthDto;
import com.gcti.portal.service.AuthService.UserScope;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.stereotype.Service;

@Service
public class CcpMetricsCache implements StatEventListener, CcpRawMetricProvider {

    private final CcpProperties props;
    private final CcpTopologyService topologyService;
    private final GenesysStatManager statManager;

    private final ConcurrentHashMap<String, CcpRawMetricSnapshot> rawMetrics = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, Map<String, CcpRawMetricSnapshot>> byObjectMetrics = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, Long> maxWaitEpochByObject = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, CcpAgentMetricDto> agentStatesByEmpId = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, ActiveCtiSample> seenActiveAgents = new ConcurrentHashMap<>();

    public static class ActiveCtiSample {
        public String customerName = "";
        public String employeeId = "";
        public String loginId = "";
        public String dnId = "";
        public String name = "";
        public long seenAtMs;
    }

    private final Set<String> dirtyCenters = ConcurrentHashMap.newKeySet();
    private volatile boolean summaryDirty = false;
    private volatile long lastUpdatedAtMs = System.currentTimeMillis();

    public CcpMetricsCache(
            CcpProperties props,
            CcpTopologyService topologyService,
            GenesysStatManager statManager) {
        this.props = props;
        this.topologyService = topologyService;
        this.statManager = statManager;
        this.statManager.addListener(this);
    }

    @Override
    public void onSpecRegistered(SubscriptionSpec spec) {
        CcpRawMetricSnapshot snap = toRawSnapshot(spec, null);
        rawMetrics.put(spec.key, snap);
        byObjectMetrics.computeIfAbsent(objectIndexKey(spec.objectType, spec.objectId), k -> new ConcurrentHashMap<>())
                .put(metricIndexKey(spec.statType, spec.filter), snap);
    }

    @Override
    public void onStatisticOpened(SubscriptionSpec spec, int statisticId) {
        CcpRawMetricSnapshot snap = rawMetrics.get(spec.key);
        if (snap != null) {
            snap.statisticId = statisticId;
            snap.status = "OPENED";
            snap.lastError = "";
        }
    }

    @Override
    public void onStatisticError(SubscriptionSpec spec, int code, String message) {
        CcpRawMetricSnapshot snap = rawMetrics.computeIfAbsent(spec.key, k -> toRawSnapshot(spec, null));
        snap.status = "ERROR";
        snap.lastError = message != null ? message : ("Error#" + code);
        snap.updatedAtMs = System.currentTimeMillis();
    }

    @Override
    public void onSpecRemoved(SubscriptionSpec spec) {
        rawMetrics.remove(spec.key);
        Map<String, CcpRawMetricSnapshot> objMap = byObjectMetrics.get(objectIndexKey(spec.objectType, spec.objectId));
        if (objMap != null) {
            objMap.remove(metricIndexKey(spec.statType, spec.filter));
        }
        if (spec.objectType == StatisticObjectType.Agent) {
            agentStatesByEmpId.remove(spec.objectId);
        }
    }

    @Override
    public void onEventInfo(SubscriptionSpec spec, EventInfo event) {
        long nowMs = System.currentTimeMillis();
        CcpRawMetricSnapshot snap = toRawSnapshot(spec, event);
        snap.status = "OPENED";
        snap.statisticId = spec.activeStatisticId;
        snap.updatedAtMs = nowMs;
        rawMetrics.put(spec.key, snap);
        byObjectMetrics.computeIfAbsent(objectIndexKey(spec.objectType, spec.objectId), k -> new ConcurrentHashMap<>())
                .put(metricIndexKey(spec.statType, spec.filter), snap);

        if (spec.statType.equals(props.getStatTypes().getMaxWaitTime())) {
            int sec = event.getIntValue() != null ? Math.max(0, event.getIntValue()) : 0;
            String objKey = objectIndexKey(spec.objectType, spec.objectId);
            if (sec > 0) {
                maxWaitEpochByObject.put(objKey, nowMs - (sec * 1000L));
            } else {
                maxWaitEpochByObject.remove(objKey);
            }
        }

        if (spec.objectType == StatisticObjectType.Agent && event.getStateValue() instanceof AgentStatus) {
            AgentStatus as = (AgentStatus) event.getStateValue();
            CcpAgentMetricDto dto = decodeAgentStatus(spec.objectId, as, nowMs);
            agentStatesByEmpId.put(spec.objectId, dto);
            if (!"LoggedOut".equalsIgnoreCase(dto.statusName) && !"Unknown".equalsIgnoreCase(dto.statusName)) {
                ActiveCtiSample sample = new ActiveCtiSample();
                sample.customerName = spec.customerName != null ? spec.customerName : "";
                sample.employeeId = spec.objectId;
                sample.loginId = dto.loginId != null ? dto.loginId : "";
                sample.dnId = dto.dnId != null ? dto.dnId : "";
                sample.seenAtMs = nowMs;
                seenActiveAgents.put(spec.objectId, sample);
            }
        }

        if (spec.customerName != null && !spec.customerName.isEmpty()) {
            dirtyCenters.add(spec.customerName);
        }
        summaryDirty = true;
        lastUpdatedAtMs = nowMs;
    }

    public boolean hasSummaryDirty() {
        return summaryDirty;
    }

    public Set<String> drainDirtyCenters() {
        summaryDirty = false;
        if (dirtyCenters.isEmpty()) return Collections.emptySet();
        Set<String> out = new HashSet<>(dirtyCenters);
        dirtyCenters.removeAll(out);
        return out;
    }

    @Override
    public List<CcpRawMetricSnapshot> listRawSnapshots(String customerFilter) {
        List<CcpRawMetricSnapshot> out = new ArrayList<>();
        for (CcpRawMetricSnapshot s : rawMetrics.values()) {
            if (customerFilter != null && !customerFilter.trim().isEmpty()
                    && !customerFilter.trim().equalsIgnoreCase(s.customerName)) {
                continue;
            }
            out.add(s);
        }
        out.sort(Comparator.comparing((CcpRawMetricSnapshot a) -> a.customerName)
                .thenComparing(a -> a.tier)
                .thenComparing(a -> a.objectType)
                .thenComparing(a -> a.objectId)
                .thenComparing(a -> a.statType));
        return out;
    }

    @Override
    public CcpCenterSummaryDto getCenterSummarySnapshot(String customerName) {
        CenterTopology ct = topologyService.getSnapshot().centersByName.get(customerName);
        if (ct == null) return null;
        return buildCenterSummary(ct);
    }

    public CcpSummaryResponse buildSummaryResponse(UserScope scope) {
        TopologySnapshot topo = topologyService.getSnapshot();
        StatServerHealthDto ssHealth = statManager.getHealth();

        CcpSummaryResponse resp = new CcpSummaryResponse();
        resp.statServerConnected = ssHealth.connected;
        resp.activeEndpoint = ssHealth.activeEndpoint;
        resp.channelState = ssHealth.channelState;
        resp.tenantName = ssHealth.tenantName;
        resp.restrictedToAssigned = scope != null && !scope.isUnrestricted();
        resp.assignedCustomers = scope != null && scope.assignedCustomers != null
                ? new ArrayList<>(scope.assignedCustomers) : Collections.emptyList();
        resp.reasonLabels = new LinkedHashMap<>(props.getReasonLabels());

        Map<String, Object> th = new LinkedHashMap<>();
        th.put("warnWaitingCalls", props.getThresholds().getWarnWaitingCalls());
        th.put("warnMaxWaitSeconds", props.getThresholds().getWarnMaxWaitSeconds());
        th.put("warnSlaPercent", props.getThresholds().getWarnSlaPercent());
        resp.thresholds = th;
        resp.updatedAtMs = lastUpdatedAtMs;

        CcpGlobalTotalsDto totals = resp.globalTotals;
        double slaWeightedSum = 0.0;
        long slaWeightCount = 0;

        for (CenterTopology ct : topo.orderedCenters) {
            if (scope != null && !scope.canAccessCustomer(ct.mapping.customerName)) {
                continue;
            }
            CcpCenterSummaryDto cs = buildCenterSummary(ct);
            resp.centers.add(cs);

            totals.activeCentersCount++;
            if (cs.alertWaiting || cs.alertWaitTime || cs.alertSla) totals.alertCentersCount++;
            totals.totalWaitingCalls += cs.waitingCalls;
            if (cs.maxWaitTimeSec > totals.maxWaitTimeSec) totals.maxWaitTimeSec = cs.maxWaitTimeSec;
            totals.totalLoggedInAgents += cs.loggedInAgents;
            totals.totalWaitAgents += cs.waitAgents;
            totals.totalOnCallAgents += cs.onCallAgents;
            totals.totalAcwAgents += cs.acwAgents;
            totals.totalNotReadyAgents += cs.notReadyAgents;
            totals.totalEnteredCalls += cs.enteredCalls;
            totals.totalAnsweredCalls += cs.answeredCalls;
            totals.totalAbandonedCalls += cs.abandonedCalls;
            if (cs.enteredCalls > 0) {
                slaWeightedSum += cs.slaPercent * cs.enteredCalls;
                slaWeightCount += cs.enteredCalls;
            }
        }

        if (totals.totalEnteredCalls > 0) {
            totals.avgAnswerRatePercent = round1(totals.totalAnsweredCalls * 100.0 / totals.totalEnteredCalls);
        }
        if (slaWeightCount > 0) {
            totals.avgSlaPercent = round1(slaWeightedSum / slaWeightCount);
        }
        return resp;
    }

    public CcpCenterDetailDto buildCenterDetail(String customerName, boolean tier2Active, int viewerCount) {
        CenterTopology ct = topologyService.getSnapshot().centersByName.get(customerName);
        if (ct == null) {
            throw new IllegalArgumentException("센터를 찾을 수 없습니다: " + customerName);
        }
        CcpCenterDetailDto detail = new CcpCenterDetailDto();
        detail.summary = buildCenterSummary(ct);
        detail.tier2Active = tier2Active;
        detail.viewerCount = viewerCount;
        detail.updatedAtMs = System.currentTimeMillis();

        Set<String> primarySet = new HashSet<>(ct.mapping.primaryCallObjects);
        for (String rp : ct.mapping.routePoints) {
            detail.queues.add(buildQueueMetric(ct, StatisticObjectType.RoutePoint, rp, primarySet.contains(rp)));
        }
        for (String vq : ct.mapping.virtQueues) {
            detail.queues.add(buildQueueMetric(ct, StatisticObjectType.Queue, vq, primarySet.contains(vq)));
        }

        for (AgentIdentity ai : ct.agents) {
            CcpAgentMetricDto live = agentStatesByEmpId.get(ai.employeeId);
            if (live != null) {
                CcpAgentMetricDto copy = new CcpAgentMetricDto();
                copy.employeeId = ai.employeeId;
                copy.name = ai.name;
                copy.loginId = live.loginId;
                copy.placeId = live.placeId;
                copy.dnId = live.dnId;
                copy.agentGroups = new ArrayList<>(ai.groups);
                copy.statusCode = live.statusCode;
                copy.statusName = live.statusName;
                copy.statusLabelKo = live.statusLabelKo;
                copy.reasonCode = live.reasonCode;
                copy.reasonLabelKo = live.reasonLabelKo;
                copy.stateChangedAtEpoch = live.stateChangedAtEpoch;
                copy.dnis = live.dnis;
                copy.ani = live.ani;
                copy.updatedAtMs = live.updatedAtMs;
                detail.agents.add(copy);
            } else {
                CcpAgentMetricDto placeholder = new CcpAgentMetricDto();
                placeholder.employeeId = ai.employeeId;
                placeholder.name = ai.name;
                placeholder.agentGroups = new ArrayList<>(ai.groups);
                placeholder.statusName = tier2Active ? "Unknown" : "Standby";
                placeholder.statusLabelKo = tier2Active ? "상태 수신 대기" : "조회 대기";
                detail.agents.add(placeholder);
            }
        }
        return detail;
    }

    private CcpCenterSummaryDto buildCenterSummary(CenterTopology ct) {
        CcpProperties.StatTypes st = props.getStatTypes();
        CcpCenterSummaryDto cs = new CcpCenterSummaryDto();
        cs.customerName = ct.mapping.customerName;
        cs.location = ct.mapping.location;
        cs.apUrl = ct.mapping.apUrl;
        cs.primaryAgentGroup = ct.mapping.primaryAgentGroup;
        cs.agentGroups = new ArrayList<>(ct.mapping.agentGroups);
        cs.queueObjects.addAll(ct.mapping.routePoints);
        cs.queueObjects.addAll(ct.mapping.virtQueues);
        cs.configuredAgents = ct.mapping.configuredAgentCount;

        // 1) Primary AgentGroup live metrics
        if (!ct.mapping.primaryAgentGroup.isEmpty()) {
            String grpKey = objectIndexKey(StatisticObjectType.GroupAgents, ct.mapping.primaryAgentGroup);
            Map<String, CcpRawMetricSnapshot> gm = byObjectMetrics.getOrDefault(grpKey, Collections.emptyMap());
            cs.loggedInAgents = getIntMetric(gm, st.getLoggedIn(), null);
            cs.waitAgents = getIntMetric(gm, st.getWait(), null);
            cs.onCallAgents = getIntMetric(gm, st.getOnCall(), null);
            cs.acwAgents = getIntMetric(gm, st.getAcw(), null);
            cs.notReadyAgents = getIntMetric(gm, st.getNotReady(), null);
            cs.inboundCalls = getLongMetric(gm, st.getInboundCalls(), null);
            cs.outboundCalls = getLongMetric(gm, st.getOutboundCalls(), null);
            cs.inboundTalkTimeSec = getLongMetric(gm, st.getInboundTalkTime(), null);
            cs.workTimeSec = getLongMetric(gm, st.getWorkTime(), null);
            cs.notReadyTimeSec = getLongMetric(gm, st.getNotReadyTime(), null);
            cs.loginTimeSec = getLongMetric(gm, st.getLoginTime(), null);

            String prefix = props.getMetrics().getNrReasonFilterPrefix();
            for (Map.Entry<Integer, String> re : props.getReasonLabels().entrySet()) {
                int cnt = getIntMetric(gm, st.getNotReady(), prefix + re.getKey());
                cs.reasonCounts.put(re.getValue(), cnt);
            }
        }

        // 2) Call/Queue metrics from primaryCallObjects (no inbound/transfer leg double counting)
        List<String> callObjs = !ct.mapping.primaryCallObjects.isEmpty()
                ? ct.mapping.primaryCallObjects
                : (!ct.mapping.routePoints.isEmpty() ? ct.mapping.routePoints : ct.mapping.virtQueues);
        Set<String> vqSet = new HashSet<>(ct.mapping.virtQueues);

        double slaWeightedSum = 0.0;
        long slaWeightCount = 0;
        long bestMaxWaitEst = 0;

        for (String objId : callObjs) {
            StatisticObjectType ot = vqSet.contains(objId) && !ct.mapping.routePoints.contains(objId)
                    ? StatisticObjectType.Queue
                    : StatisticObjectType.RoutePoint;
            CcpQueueMetricDto qm = buildQueueMetric(ct, ot, objId, true);
            cs.waitingCalls += qm.waitingCalls;
            if (qm.maxWaitTimeSec > cs.maxWaitTimeSec) cs.maxWaitTimeSec = qm.maxWaitTimeSec;
            Long est = maxWaitEpochByObject.get(objectIndexKey(ot, objId));
            if (est != null && est > 0 && (bestMaxWaitEst == 0 || est < bestMaxWaitEst)) {
                bestMaxWaitEst = est;
            }
            cs.enteredCalls += qm.enteredCalls;
            cs.answeredCalls += qm.answeredCalls;
            cs.abandonedCalls += qm.abandonedCalls;
            if (qm.enteredCalls > 0) {
                slaWeightedSum += qm.serviceFactorPercent * qm.enteredCalls;
                slaWeightCount += qm.enteredCalls;
            }
            if (qm.updatedAtMs > cs.updatedAtMs) cs.updatedAtMs = qm.updatedAtMs;
        }
        cs.maxWaitEstimatedAtMs = cs.waitingCalls > 0 ? bestMaxWaitEst : 0;

        if (cs.enteredCalls > 0) {
            cs.answerRatePercent = round1(cs.answeredCalls * 100.0 / cs.enteredCalls);
            cs.abandonRatePercent = round1(cs.abandonedCalls * 100.0 / cs.enteredCalls);
        }
        if (slaWeightCount > 0) {
            cs.slaPercent = round1(slaWeightedSum / slaWeightCount);
        }
        long ahtDenom = cs.inboundCalls > 0 ? cs.inboundCalls : cs.answeredCalls;
        if (ahtDenom > 0) {
            cs.ahtSeconds = round1((cs.inboundTalkTimeSec + cs.workTimeSec) / (double) ahtDenom);
        }

        CcpProperties.Thresholds th = props.getThresholds();
        cs.alertWaiting = th.getWarnWaitingCalls() > 0 && cs.waitingCalls >= th.getWarnWaitingCalls();
        cs.alertWaitTime = th.getWarnMaxWaitSeconds() > 0 && cs.maxWaitTimeSec >= th.getWarnMaxWaitSeconds();
        cs.alertSla = cs.enteredCalls > 0 && th.getWarnSlaPercent() > 0 && cs.slaPercent < th.getWarnSlaPercent();

        if (cs.updatedAtMs == 0) cs.updatedAtMs = lastUpdatedAtMs;
        return cs;
    }

    private CcpQueueMetricDto buildQueueMetric(
            CenterTopology ct,
            StatisticObjectType ot,
            String objId,
            boolean primary) {
        CcpProperties.StatTypes st = props.getStatTypes();
        String key = objectIndexKey(ot, objId);
        Map<String, CcpRawMetricSnapshot> m = byObjectMetrics.getOrDefault(key, Collections.emptyMap());

        CcpQueueMetricDto q = new CcpQueueMetricDto();
        q.objectId = objId;
        q.objectType = ot.name();
        q.label = ct.queueLabels.getOrDefault(objId, objId.replace("@" + topologyService.getSnapshot().switchName, ""));
        q.primaryForCenter = primary;
        q.waitingCalls = getIntMetric(m, st.getWaitingCalls(), null);
        q.maxWaitTimeSec = getIntMetric(m, st.getMaxWaitTime(), null);
        q.enteredCalls = getLongMetric(m, st.getEnteredCalls(), null);
        q.answeredCalls = getLongMetric(m, st.getAnsweredCalls(), null);
        q.abandonedCalls = getLongMetric(m, st.getAbandonedCalls(), null);
        q.serviceFactorPercent = round1(getDoubleMetric(m, st.getServiceFactor(), null));
        if (q.enteredCalls > 0) {
            q.answerRatePercent = round1(q.answeredCalls * 100.0 / q.enteredCalls);
        }
        long maxTs = 0;
        for (CcpRawMetricSnapshot s : m.values()) {
            if (s.updatedAtMs > maxTs) maxTs = s.updatedAtMs;
        }
        q.updatedAtMs = maxTs;
        return q;
    }

    private CcpAgentMetricDto decodeAgentStatus(String empId, AgentStatus as, long nowMs) {
        CcpAgentMetricDto dto = new CcpAgentMetricDto();
        dto.employeeId = empId;
        dto.loginId = as.getLoginId() != null ? as.getLoginId() : "";
        dto.statusCode = as.getStatus();
        DnActions act = DnActions.valueOf(as.getStatus());
        dto.statusName = act != null ? act.name() : ("Status_" + as.getStatus());
        dto.stateChangedAtEpoch = as.getTime();
        dto.updatedAtMs = nowMs;

        PlaceStatus ps = as.getPlace();
        if (ps != null) {
            dto.placeId = ps.getPlaceId() != null ? ps.getPlaceId() : "";
            DnStatusesCollection dns = ps.getDnStatuses();
            if (dns != null && dns.getCount() > 0) {
                for (int i = 0; i < dns.getCount(); i++) {
                    DnStatus ds = dns.getItem(i);
                    if (ds == null) continue;
                    if (dto.dnId.isEmpty() && ds.getDnId() != null) dto.dnId = ds.getDnId();
                    DnActionCollection actions = ds.getActions();
                    if (actions != null) {
                        for (int j = 0; j < actions.getCount(); j++) {
                            DnAction da = actions.getItem(j);
                            if (da == null) continue;
                            if (da.getDnis() != null && !da.getDnis().isEmpty()) dto.dnis = da.getDnis();
                            if (da.getAni() != null && !da.getAni().isEmpty()) dto.ani = da.getAni();
                            if (da.getAction() == DnActions.NotReadyForNextCall && da.getUserData() != null) {
                                Integer rc = extractReasonCode(da.getUserData());
                                if (rc != null) dto.reasonCode = rc;
                            }
                        }
                    }
                }
            }
        }
        dto.statusLabelKo = mapStatusKo(dto.statusName);
        if (dto.reasonCode != null) {
            dto.reasonLabelKo = props.getReasonLabels().getOrDefault(dto.reasonCode, "사유#" + dto.reasonCode);
        }
        return dto;
    }

    private static Integer extractReasonCode(KeyValueCollection kv) {
        if (kv == null) return null;
        KeyValuePair pair = kv.getPair("Reason");
        if (pair == null) {
            for (Object o : kv) {
                if (o instanceof KeyValuePair) {
                    KeyValuePair p = (KeyValuePair) o;
                    if ("Reason".equalsIgnoreCase(p.getStringKey())) {
                        pair = p;
                        break;
                    }
                }
            }
        }
        if (pair == null || pair.getValue() == null) return null;
        try {
            return Integer.parseInt(String.valueOf(pair.getValue()).trim());
        } catch (Exception ex) {
            return null;
        }
    }

    private static String mapStatusKo(String statusName) {
        if (statusName == null) return "알수없음";
        switch (statusName) {
            case "WaitForNextCall": return "대기";
            case "NotReadyForNextCall": return "이석";
            case "CallInbound": return "IB 통화";
            case "CallOutbound":
            case "CallDialing": return "OB 통화";
            case "CallConsult":
            case "CallInternal":
            case "CallUnknown": return "내선/호전환";
            case "CallRinging": return "벨울림";
            case "CallOnHold": return "보류";
            case "AfterCallWork":
            case "AfterCallWorkInbound":
            case "AfterCallWorkOutbound":
            case "AfterCallWorkConsult":
            case "AfterCallWorkInternal":
            case "AfterCallWorkUnknown": return "후처리";
            case "LoggedOut":
            case "NotMonitored": return "로그아웃";
            case "LoggedIn":
            case "Monitored": return "로그인";
            default: return statusName;
        }
    }

    private static CcpRawMetricSnapshot toRawSnapshot(SubscriptionSpec spec, EventInfo ev) {
        CcpRawMetricSnapshot s = new CcpRawMetricSnapshot();
        s.key = spec.key;
        s.tier = spec.tier;
        s.customerName = spec.customerName;
        s.objectId = spec.objectId;
        s.objectType = spec.objectType.name();
        s.statType = spec.statType;
        s.timeProfile = spec.timeProfile;
        s.timeRange = spec.timeRange != null ? spec.timeRange : "";
        s.filter = spec.filter != null ? spec.filter : "";
        s.statisticId = spec.activeStatisticId;
        s.status = spec.status;
        s.lastError = spec.lastError;
        if (ev != null) {
            s.intValue = ev.getIntValue();
            s.stringValue = ev.getStringValue() != null ? ev.getStringValue() : "";
            s.intervalLength = ev.getIntervalLength();
            s.serverTimestamp = ev.getTimestamp();
            if (ev.getStateValue() != null) {
                s.rawStateSummary = ev.getStateValue().toString();
            }
        }
        return s;
    }

    private static int getIntMetric(Map<String, CcpRawMetricSnapshot> m, String statType, String filter) {
        CcpRawMetricSnapshot s = m.get(metricIndexKey(statType, filter));
        if (s == null) return 0;
        if (s.intValue != null) return s.intValue;
        try { return (int) Math.round(Double.parseDouble(s.stringValue)); } catch (Exception e) { return 0; }
    }

    private static long getLongMetric(Map<String, CcpRawMetricSnapshot> m, String statType, String filter) {
        CcpRawMetricSnapshot s = m.get(metricIndexKey(statType, filter));
        if (s == null) return 0L;
        if (s.stringValue != null && !s.stringValue.isEmpty()) {
            try { return Math.round(Double.parseDouble(s.stringValue)); } catch (Exception ignored) {}
        }
        return s.intValue != null ? s.intValue.longValue() : 0L;
    }

    private static double getDoubleMetric(Map<String, CcpRawMetricSnapshot> m, String statType, String filter) {
        CcpRawMetricSnapshot s = m.get(metricIndexKey(statType, filter));
        if (s == null) return 0.0;
        if (s.stringValue != null && !s.stringValue.isEmpty()) {
            try { return Double.parseDouble(s.stringValue); } catch (Exception ignored) {}
        }
        return s.intValue != null ? s.intValue.doubleValue() : 0.0;
    }

    private static String objectIndexKey(StatisticObjectType ot, String objId) {
        return ot.name() + "|" + objId;
    }

    private static String metricIndexKey(String statType, String filter) {
        return statType + "|" + (filter != null ? filter : "");
    }

    public List<ActiveCtiSample> snapshotActiveCtiSamples() {
        TopologySnapshot topo = topologyService.getSnapshot();
        Map<String, String> custByEmp = new HashMap<>();
        Map<String, String> nameByEmp = new HashMap<>();
        if (topo != null && topo.orderedCenters != null) {
            for (CenterTopology ct : topo.orderedCenters) {
                if (ct == null || ct.agents == null) continue;
                String cname = ct.mapping != null && ct.mapping.customerName != null ? ct.mapping.customerName : "";
                for (AgentIdentity ai : ct.agents) {
                    if (ai == null || ai.employeeId == null || ai.employeeId.isEmpty()) continue;
                    custByEmp.putIfAbsent(ai.employeeId, cname);
                    if (ai.name != null && !ai.name.isEmpty()) {
                        nameByEmp.putIfAbsent(ai.employeeId, ai.name);
                    }
                }
            }
        }
        List<ActiveCtiSample> out = new ArrayList<>();
        for (ActiveCtiSample s : seenActiveAgents.values()) {
            ActiveCtiSample copy = new ActiveCtiSample();
            copy.customerName = (s.customerName != null && !s.customerName.isEmpty())
                    ? s.customerName
                    : custByEmp.getOrDefault(s.employeeId, "");
            copy.employeeId = s.employeeId;
            copy.loginId = s.loginId;
            copy.dnId = s.dnId;
            copy.name = nameByEmp.getOrDefault(s.employeeId, "");
            copy.seenAtMs = s.seenAtMs;
            out.add(copy);
        }
        return out;
    }

    private static double round1(double v) {
        return Math.round(v * 10.0) / 10.0;
    }
}
