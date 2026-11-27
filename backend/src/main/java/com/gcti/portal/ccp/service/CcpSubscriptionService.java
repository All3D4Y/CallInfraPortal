package com.gcti.portal.ccp.service;

import com.genesyslab.platform.reporting.protocol.statserver.StatisticObjectType;
import com.gcti.portal.ccp.config.CcpProperties;
import com.gcti.portal.ccp.dto.CcpDtos.CcpStreamEventDto;
import com.gcti.portal.ccp.service.CcpTopologyService.AgentIdentity;
import com.gcti.portal.ccp.service.CcpTopologyService.CenterTopology;
import com.gcti.portal.ccp.service.CcpTopologyService.TopologySnapshot;
import com.gcti.portal.ccp.service.GenesysStatManager.SubscriptionSpec;
import com.gcti.portal.service.AuthService.UserScope;
import java.io.IOException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import javax.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

@Service
public class CcpSubscriptionService {

    private static final Logger log = LoggerFactory.getLogger(CcpSubscriptionService.class);

    private static class Tier2State {
        final String customerName;
        final AtomicInteger viewerCount = new AtomicInteger(0);
        final List<String> activeKeys = new CopyOnWriteArrayList<>();
        volatile boolean subscribed;
        volatile long graceDeadlineMs;

        Tier2State(String customerName) {
            this.customerName = customerName;
        }
    }

    private static class StreamClient {
        final SseEmitter emitter;
        final UserScope scope;
        final String customerFilter;
        final AtomicBoolean closed = new AtomicBoolean(false);

        StreamClient(SseEmitter emitter, UserScope scope, String customerFilter) {
            this.emitter = emitter;
            this.scope = scope;
            this.customerFilter = customerFilter;
        }
    }

    private final CcpProperties props;
    private final GenesysStatManager statManager;
    private final CcpTopologyService topologyService;
    private final CcpMetricsCache metricsCache;

    private final Map<String, Tier2State> tier2States = new ConcurrentHashMap<>();
    private final Set<String> tier1ActiveKeys = ConcurrentHashMap.newKeySet();
    private final CopyOnWriteArrayList<StreamClient> clients = new CopyOnWriteArrayList<>();

    private final ScheduledExecutorService startupExec = Executors.newSingleThreadScheduledExecutor(r -> {
        Thread t = new Thread(r, "ccp-startup-init");
        t.setDaemon(true);
        return t;
    });

    public CcpSubscriptionService(
            CcpProperties props,
            GenesysStatManager statManager,
            CcpTopologyService topologyService,
            CcpMetricsCache metricsCache) {
        this.props = props;
        this.statManager = statManager;
        this.topologyService = topologyService;
        this.metricsCache = metricsCache;
    }

    @EventListener(ApplicationReadyEvent.class)
    public void onReady() {
        startupExec.schedule(this::initCcpSubscriptionsSafe, 2, TimeUnit.SECONDS);
    }

    @PreDestroy
    public void shutdown() {
        startupExec.shutdownNow();
        for (StreamClient sc : clients) {
            try { sc.emitter.complete(); } catch (Exception ignored) {}
        }
        clients.clear();
    }

    public synchronized void initCcpSubscriptionsSafe() {
        try {
            if (props.getStatServer().isAutoConnectOnStartup()) {
                statManager.ensureConnectedAsyncSafe();
            }
            TopologySnapshot topo = topologyService.refreshTopology();
            syncTier1Subscriptions(topo);
        } catch (Exception ex) {
            log.warn("CCP initial setup error: {}", ex.getMessage());
        }
    }

    public synchronized void refreshTopologyAndSyncTier1() {
        TopologySnapshot topo = topologyService.refreshTopology();
        syncTier1Subscriptions(topo);
    }

    public synchronized void syncTier1Subscriptions(TopologySnapshot topo) {
        String tenant = statManager.getActiveTenantName();
        String tp = props.getMetrics().getTimeProfile();
        String tr = props.getMetrics().getSlaTimeRange();
        CcpProperties.StatTypes st = props.getStatTypes();
        String nrPrefix = props.getMetrics().getNrReasonFilterPrefix();

        Set<String> desiredKeys = new HashSet<>();
        List<SubscriptionSpec> toOpen = new ArrayList<>();

        for (CenterTopology ct : topo.orderedCenters) {
            String cname = ct.mapping.customerName;
            if (!ct.mapping.primaryAgentGroup.isEmpty()) {
                String ag = ct.mapping.primaryAgentGroup;
                String[] groupStats = new String[] {
                    st.getLoggedIn(), st.getWait(), st.getOnCall(), st.getAcw(), st.getNotReady(),
                    st.getInboundCalls(), st.getOutboundCalls(), st.getInboundTalkTime(),
                    st.getWorkTime(), st.getNotReadyTime(), st.getLoginTime()
                };
                for (String statType : groupStats) {
                    SubscriptionSpec sp = makeSpec("TIER1", cname, ag, StatisticObjectType.GroupAgents, statType, tp, null, null, tenant);
                    desiredKeys.add(sp.key);
                    toOpen.add(sp);
                }
                for (Integer rc : props.getReasonLabels().keySet()) {
                    SubscriptionSpec sp = makeSpec("TIER1", cname, ag, StatisticObjectType.GroupAgents,
                            st.getNotReady(), tp, null, nrPrefix + rc, tenant);
                    desiredKeys.add(sp.key);
                    toOpen.add(sp);
                }
            }

            for (String rp : ct.mapping.routePoints) {
                addCallObjectSpecs("TIER1", cname, rp, StatisticObjectType.RoutePoint, tp, tr, tenant, desiredKeys, toOpen);
            }
            for (String vq : ct.mapping.virtQueues) {
                addCallObjectSpecs("TIER1", cname, vq, StatisticObjectType.Queue, tp, tr, tenant, desiredKeys, toOpen);
            }
        }

        // Unsubscribe removed Tier 1 metrics
        for (String existing : new ArrayList<>(tier1ActiveKeys)) {
            if (!desiredKeys.contains(existing)) {
                statManager.unsubscribe(existing);
                tier1ActiveKeys.remove(existing);
            }
        }
        // Subscribe new Tier 1 metrics
        for (SubscriptionSpec sp : toOpen) {
            if (tier1ActiveKeys.add(sp.key)) {
                statManager.subscribe(sp);
            }
        }
        log.info("CCP Tier 1 subscriptions synchronized: {} metrics across {} centers",
                tier1ActiveKeys.size(), topo.orderedCenters.size());
    }

    private void addCallObjectSpecs(
            String tier,
            String cname,
            String objId,
            StatisticObjectType ot,
            String tp,
            String tr,
            String tenant,
            Set<String> desiredKeys,
            List<SubscriptionSpec> out) {
        CcpProperties.StatTypes st = props.getStatTypes();
        String[] qStats = new String[] {
            st.getWaitingCalls(), st.getMaxWaitTime(), st.getEnteredCalls(), st.getAnsweredCalls(), st.getAbandonedCalls()
        };
        for (String sType : qStats) {
            SubscriptionSpec sp = makeSpec(tier, cname, objId, ot, sType, tp, null, null, tenant);
            desiredKeys.add(sp.key);
            out.add(sp);
        }
        if (tr != null && !tr.isEmpty()) {
            SubscriptionSpec sla = makeSpec(tier, cname, objId, ot, st.getServiceFactor(), tp, tr, null, tenant);
            desiredKeys.add(sla.key);
            out.add(sla);
        }
    }

    public boolean isTier2Active(String customerName) {
        Tier2State s = tier2States.get(customerName);
        return s != null && s.subscribed;
    }

    public int getTier2ViewerCount(String customerName) {
        Tier2State s = tier2States.get(customerName);
        return s != null ? Math.max(0, s.viewerCount.get()) : 0;
    }

    public void touchTier2Grace(String customerName) {
        Tier2State state = tier2States.computeIfAbsent(customerName, Tier2State::new);
        state.graceDeadlineMs = System.currentTimeMillis() + (props.getMetrics().getTier2GraceSeconds() * 1000L);
        ensureTier2Subscribed(state);
    }

    private void acquireTier2Viewer(String customerName) {
        if (customerName == null || customerName.trim().isEmpty()) return;
        Tier2State state = tier2States.computeIfAbsent(customerName.trim(), Tier2State::new);
        state.viewerCount.incrementAndGet();
        ensureTier2Subscribed(state);
    }

    private void releaseTier2Viewer(String customerName) {
        if (customerName == null || customerName.trim().isEmpty()) return;
        Tier2State state = tier2States.get(customerName.trim());
        if (state == null) return;
        int remain = state.viewerCount.decrementAndGet();
        if (remain <= 0) {
            state.viewerCount.set(0);
            state.graceDeadlineMs = System.currentTimeMillis() + (props.getMetrics().getTier2GraceSeconds() * 1000L);
        }
    }

    private void ensureTier2Subscribed(Tier2State state) {
        if (state.subscribed) return;
        synchronized (state) {
            if (state.subscribed) return;
            CenterTopology ct = topologyService.getSnapshot().centersByName.get(state.customerName);
            if (ct == null) return;
            String tenant = statManager.getActiveTenantName();
            String tp = props.getMetrics().getTimeProfile();
            String statType = props.getStatTypes().getAgentState();
            for (AgentIdentity ai : ct.agents) {
                SubscriptionSpec sp = makeSpec("TIER2", state.customerName, ai.employeeId,
                        StatisticObjectType.Agent, statType, tp, null, null, tenant);
                state.activeKeys.add(sp.key);
                statManager.subscribe(sp);
            }
            state.subscribed = true;
            log.info("CCP Tier 2 activated for '{}' ({} agents)", state.customerName, ct.agents.size());
        }
    }

    @Scheduled(fixedDelay = 10_000)
    public void reapExpiredTier2() {
        long now = System.currentTimeMillis();
        for (Tier2State state : tier2States.values()) {
            if (state.subscribed && state.viewerCount.get() <= 0 && now >= state.graceDeadlineMs) {
                synchronized (state) {
                    if (state.subscribed && state.viewerCount.get() <= 0 && now >= state.graceDeadlineMs) {
                        for (String key : state.activeKeys) {
                            statManager.unsubscribe(key);
                        }
                        int closedCount = state.activeKeys.size();
                        state.activeKeys.clear();
                        state.subscribed = false;
                        log.info("CCP Tier 2 released after grace period for '{}' ({} agents unsubscribed)",
                                state.customerName, closedCount);
                    }
                }
            }
        }
    }

    public SseEmitter registerStream(UserScope scope, String customerFilter) {
        String cf = (customerFilter != null && !customerFilter.trim().isEmpty()) ? customerFilter.trim() : "";
        SseEmitter emitter = new SseEmitter(0L);
        StreamClient sc = new StreamClient(emitter, scope, cf);
        clients.add(sc);

        Runnable cleanup = () -> closeClient(sc);
        emitter.onCompletion(cleanup);
        emitter.onTimeout(cleanup);
        emitter.onError(ex -> cleanup.run());

        if (!cf.isEmpty()) {
            acquireTier2Viewer(cf);
        }

        // Send initial SNAPSHOT immediately
        try {
            CcpStreamEventDto ev = new CcpStreamEventDto();
            ev.type = "SNAPSHOT";
            ev.customerName = cf;
            ev.summary = metricsCache.buildSummaryResponse(scope);
            if (!cf.isEmpty() && topologyService.getSnapshot().centersByName.containsKey(cf)) {
                ev.centerDetail = metricsCache.buildCenterDetail(cf, isTier2Active(cf), getTier2ViewerCount(cf));
            }
            ev.updatedAtMs = System.currentTimeMillis();
            emitter.send(SseEmitter.event().name("ccp").data(ev));
        } catch (Exception ex) {
            closeClient(sc);
        }
        return emitter;
    }

    @Scheduled(fixedDelayString = "${ccp.metrics.stream-interval-ms:750}")
    public void broadcastBatches() {
        if (clients.isEmpty()) {
            metricsCache.drainDirtyCenters();
            return;
        }
        Set<String> dirty = metricsCache.drainDirtyCenters();
        if (dirty.isEmpty() && !metricsCache.hasSummaryDirty()) return;

        long now = System.currentTimeMillis();
        Map<String, CcpStreamEventDto> cacheByScopeKey = new HashMap<>();

        for (StreamClient sc : clients) {
            if (sc.closed.get()) continue;
            try {
                String cKey = (sc.scope != null ? sc.scope.username : "") + "|" + sc.customerFilter;
                CcpStreamEventDto payload = cacheByScopeKey.get(cKey);
                if (payload == null) {
                    payload = new CcpStreamEventDto();
                    payload.type = "UPDATE";
                    payload.customerName = sc.customerFilter;
                    payload.summary = metricsCache.buildSummaryResponse(sc.scope);
                    if (!sc.customerFilter.isEmpty()
                            && topologyService.getSnapshot().centersByName.containsKey(sc.customerFilter)) {
                        payload.centerDetail = metricsCache.buildCenterDetail(
                                sc.customerFilter,
                                isTier2Active(sc.customerFilter),
                                getTier2ViewerCount(sc.customerFilter));
                    }
                    payload.updatedAtMs = now;
                    cacheByScopeKey.put(cKey, payload);
                }
                sc.emitter.send(SseEmitter.event().name("ccp").data(payload));
            } catch (IOException | IllegalStateException ex) {
                closeClient(sc);
            }
        }
    }

    @Scheduled(fixedDelay = 15_000)
    public void sendHeartbeats() {
        if (clients.isEmpty()) return;
        String hb = "{\"ts\":" + System.currentTimeMillis() + "}";
        for (StreamClient sc : clients) {
            if (sc.closed.get()) continue;
            try {
                sc.emitter.send(SseEmitter.event().name("heartbeat").data(hb));
            } catch (IOException | IllegalStateException ex) {
                closeClient(sc);
            }
        }
    }

    private void closeClient(StreamClient sc) {
        if (sc.closed.compareAndSet(false, true)) {
            clients.remove(sc);
            if (!sc.customerFilter.isEmpty()) {
                releaseTier2Viewer(sc.customerFilter);
            }
            try { sc.emitter.complete(); } catch (Exception ignored) {}
        }
    }

    private static SubscriptionSpec makeSpec(
            String tier,
            String customerName,
            String objectId,
            StatisticObjectType objectType,
            String statType,
            String timeProfile,
            String timeRange,
            String filter,
            String tenantName) {
        String key = tier + "|" + customerName + "|" + objectType.name() + "|" + objectId
                + "|" + statType + "|" + (timeProfile != null ? timeProfile : "")
                + "|" + (timeRange != null ? timeRange : "")
                + "|" + (filter != null ? filter : "");
        return new SubscriptionSpec(key, tier, customerName, objectId, objectType, statType,
                timeProfile, timeRange, filter, tenantName);
    }
}
