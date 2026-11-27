package com.gcti.portal.ccp.service;

import com.genesyslab.platform.applicationblocks.warmstandby.WarmStandbyConfiguration;
import com.genesyslab.platform.applicationblocks.warmstandby.WarmStandbyService;
import com.genesyslab.platform.applicationblocks.warmstandby.WarmStandbyState;
import com.genesyslab.platform.commons.connection.configuration.PropertyConfiguration;
import com.genesyslab.platform.commons.protocol.ChannelClosedEvent;
import com.genesyslab.platform.commons.protocol.ChannelErrorEvent;
import com.genesyslab.platform.commons.protocol.ChannelListener;
import com.genesyslab.platform.commons.protocol.ChannelState;
import com.genesyslab.platform.commons.protocol.Endpoint;
import com.genesyslab.platform.commons.protocol.Message;
import com.genesyslab.platform.reporting.protocol.StatServerProtocol;
import com.genesyslab.platform.reporting.protocol.statserver.Notification;
import com.genesyslab.platform.reporting.protocol.statserver.NotificationMode;
import com.genesyslab.platform.reporting.protocol.statserver.StatisticMetric;
import com.genesyslab.platform.reporting.protocol.statserver.StatisticObject;
import com.genesyslab.platform.reporting.protocol.statserver.StatisticObjectType;
import com.genesyslab.platform.reporting.protocol.statserver.events.EventError;
import com.genesyslab.platform.reporting.protocol.statserver.events.EventInfo;
import com.genesyslab.platform.reporting.protocol.statserver.events.EventStatisticClosed;
import com.genesyslab.platform.reporting.protocol.statserver.events.EventStatisticOpened;
import com.genesyslab.platform.reporting.protocol.statserver.requests.RequestCloseStatistic;
import com.genesyslab.platform.reporting.protocol.statserver.requests.RequestOpenStatistic;
import com.gcti.portal.ccp.config.CcpProperties;
import com.gcti.portal.dto.CommonDtos.StatServerHealthDto;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.util.ArrayList;
import java.util.EventObject;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.atomic.AtomicInteger;
import javax.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

@Component
public class GenesysStatManager {

    private static final Logger log = LoggerFactory.getLogger(GenesysStatManager.class);

    public static class SubscriptionSpec {
        public final String key;
        public final String tier;
        public final String customerName;
        public final String objectId;
        public final StatisticObjectType objectType;
        public final String statType;
        public final String timeProfile;
        public final String timeRange;
        public final String filter;
        public final String tenantName;

        public volatile int currentTag;
        public volatile Integer activeStatisticId;
        public volatile String status = "PENDING";
        public volatile String lastError = "";

        public SubscriptionSpec(
                String key,
                String tier,
                String customerName,
                String objectId,
                StatisticObjectType objectType,
                String statType,
                String timeProfile,
                String timeRange,
                String filter,
                String tenantName) {
            this.key = key;
            this.tier = tier;
            this.customerName = customerName;
            this.objectId = objectId;
            this.objectType = objectType;
            this.statType = statType;
            this.timeProfile = timeProfile;
            this.timeRange = timeRange;
            this.filter = filter;
            this.tenantName = tenantName;
        }
    }

    public interface StatEventListener {
        void onSpecRegistered(SubscriptionSpec spec);
        void onStatisticOpened(SubscriptionSpec spec, int statisticId);
        void onEventInfo(SubscriptionSpec spec, EventInfo event);
        void onStatisticError(SubscriptionSpec spec, int code, String message);
        void onSpecRemoved(SubscriptionSpec spec);
    }

    private final CcpProperties props;
    private final Object connLock = new Object();
    private final AtomicInteger tagSeq = new AtomicInteger(1000);
    private final ScheduledExecutorService worker = Executors.newSingleThreadScheduledExecutor(r -> {
        Thread t = new Thread(r, "ccp-stat-worker");
        t.setDaemon(true);
        return t;
    });

    private final Map<String, SubscriptionSpec> registeredSpecs = new ConcurrentHashMap<>();
    private final Map<Integer, SubscriptionSpec> specByTag = new ConcurrentHashMap<>();
    private final List<StatEventListener> listeners = new CopyOnWriteArrayList<>();

    private String curPrimaryHost;
    private int curPrimaryPort;
    private String curBackupHost;
    private int curBackupPort;
    private String curClientName;
    private String curTenantName;

    private volatile StatServerProtocol protocol;
    private volatile WarmStandbyService warmStandby;
    private volatile String lastError = "";

    public GenesysStatManager(CcpProperties props) {
        this.props = props;
        CcpProperties.StatServer ss = props.getStatServer();
        this.curPrimaryHost = ss.getPrimaryHost();
        this.curPrimaryPort = ss.getPrimaryPort();
        this.curBackupHost = ss.getBackupHost();
        this.curBackupPort = ss.getBackupPort();
        this.curClientName = ss.getClientName();
        this.curTenantName = ss.getTenantName();
    }

    public void addListener(StatEventListener listener) {
        if (listener != null && !listeners.contains(listener)) {
            listeners.add(listener);
        }
    }

    public Map<String, Object> getCurrentSettingsSnapshot() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("primaryHost", curPrimaryHost);
        m.put("primaryPort", curPrimaryPort);
        m.put("backupHost", curBackupHost);
        m.put("backupPort", curBackupPort);
        m.put("clientName", curClientName);
        m.put("tenantName", curTenantName);
        m.put("stringsEncoding", props.getStatServer().getStringsEncoding());
        m.put("timeProfile", props.getMetrics().getTimeProfile());
        m.put("slaTimeRange", props.getMetrics().getSlaTimeRange());
        m.put("warnWaitingCalls", props.getThresholds().getWarnWaitingCalls());
        m.put("warnMaxWaitSeconds", props.getThresholds().getWarnMaxWaitSeconds());
        m.put("warnSlaPercent", props.getThresholds().getWarnSlaPercent());
        return m;
    }

    public void applySettingsWithoutConnect(Map<String, Object> map) {
        if (map == null || map.isEmpty()) return;
        synchronized (connLock) {
            if (notBlank(str(map.get("primaryHost")))) curPrimaryHost = str(map.get("primaryHost")).trim();
            Integer pp = toInt(map.get("primaryPort"));
            if (pp != null && pp > 0) curPrimaryPort = pp;
            if (map.get("backupHost") != null) curBackupHost = str(map.get("backupHost")).trim();
            Integer bp = toInt(map.get("backupPort"));
            if (bp != null && bp >= 0) curBackupPort = bp;
            if (notBlank(str(map.get("clientName")))) curClientName = str(map.get("clientName")).trim();
            if (notBlank(str(map.get("tenantName")))) curTenantName = str(map.get("tenantName")).trim();
        }
        if (notBlank(str(map.get("timeProfile")))) {
            props.getMetrics().setTimeProfile(str(map.get("timeProfile")).trim());
        }
        if (notBlank(str(map.get("slaTimeRange")))) {
            props.getMetrics().setSlaTimeRange(str(map.get("slaTimeRange")).trim());
        }
        Integer wc = toInt(map.get("warnWaitingCalls"));
        if (wc != null && wc >= 0) props.getThresholds().setWarnWaitingCalls(wc);
        Integer mw = toInt(map.get("warnMaxWaitSeconds"));
        if (mw != null && mw >= 0) props.getThresholds().setWarnMaxWaitSeconds(mw);
        Double sla = toDouble(map.get("warnSlaPercent"));
        if (sla != null && sla >= 0) props.getThresholds().setWarnSlaPercent(sla);
    }

    public String getActiveTenantName() {
        return notBlank(curTenantName) ? curTenantName : "Environment";
    }

    public StatServerHealthDto connect(Map<String, Object> overrides) throws Exception {
        if (overrides != null) applySettingsWithoutConnect(overrides);
        synchronized (connLock) {
            closeInternal();
            openInternal();
        }
        return getHealth();
    }

    public void disconnect() {
        synchronized (connLock) {
            closeAllActiveStatisticsOnChannel();
            closeInternal();
            lastError = "";
        }
    }

    public boolean ensureConnectedAsyncSafe() {
        synchronized (connLock) {
            StatServerProtocol p = this.protocol;
            if (p != null && p.getState() == ChannelState.Opened) return true;
            try {
                closeInternal();
                openInternal();
                return true;
            } catch (Exception ex) {
                log.warn("StatServer connect failed: {}", ex.getMessage());
                lastError = ex.getMessage();
                return false;
            }
        }
    }

    public void subscribe(SubscriptionSpec spec) {
        if (spec == null || registeredSpecs.containsKey(spec.key)) return;
        registeredSpecs.put(spec.key, spec);
        for (StatEventListener l : listeners) l.onSpecRegistered(spec);
        worker.submit(() -> {
            StatServerProtocol p = this.protocol;
            if (p != null && p.getState() == ChannelState.Opened) {
                sendOpen(p, spec);
            }
        });
    }

    public void unsubscribe(String key) {
        SubscriptionSpec spec = registeredSpecs.remove(key);
        if (spec == null) return;
        for (StatEventListener l : listeners) l.onSpecRemoved(spec);
        worker.submit(() -> {
            StatServerProtocol p = this.protocol;
            Integer statId = spec.activeStatisticId;
            if (spec.currentTag > 0) specByTag.remove(spec.currentTag);
            if (p != null && p.getState() == ChannelState.Opened && statId != null) {
                try {
                    RequestCloseStatistic req = RequestCloseStatistic.create();
                    req.setStatisticId(statId);
                    p.send(req);
                } catch (Exception ex) {
                    log.debug("Close stat {} failed: {}", spec.key, ex.getMessage());
                }
            }
            spec.activeStatisticId = null;
            spec.status = "CLOSED";
        });
    }

    public StatServerHealthDto getHealth() {
        StatServerHealthDto h = new StatServerHealthDto();
        h.tenantName = getActiveTenantName();
        synchronized (connLock) {
            StatServerProtocol p = this.protocol;
            if (p != null) {
                ChannelState st = p.getState();
                h.channelState = st != null ? st.toString() : "Closed";
                h.connected = (st == ChannelState.Opened);
                h.activeEndpoint = p.getEndpoint() != null ? p.getEndpoint().getUri().toString() : "";
            } else {
                h.channelState = ChannelState.Closed.toString();
                h.connected = false;
                h.activeEndpoint = "";
            }
            WarmStandbyService ws = this.warmStandby;
            h.warmStandbyState = (ws != null && ws.getState() != null) ? ws.getState().toString() : "Stopped";
            h.lastError = lastError;
        }
        int opened = 0;
        int failed = 0;
        java.util.Set<String> tier1Custs = new java.util.HashSet<>();
        int tier2Count = 0;
        for (SubscriptionSpec s : registeredSpecs.values()) {
            if ("OPENED".equals(s.status)) opened++;
            else if ("ERROR".equals(s.status)) failed++;
            if ("TIER1".equals(s.tier) && notBlank(s.customerName)) tier1Custs.add(s.customerName);
            else if ("TIER2".equals(s.tier)) tier2Count++;
        }
        h.openedMetricsCount = opened;
        h.failedMetricsCount = failed;
        h.tier1CentersCount = tier1Custs.size();
        h.tier2ActiveAgentsCount = tier2Count;
        return h;
    }

    @PreDestroy
    public void shutdown() {
        disconnect();
        worker.shutdownNow();
    }

    private void openInternal() throws Exception {
        String enc = notBlank(props.getStatServer().getStringsEncoding()) ? props.getStatServer().getStringsEncoding() : "euc-kr";
        int probeMs = Math.max(500, props.getStatServer().getTcpProbeTimeoutMs());

        PropertyConfiguration pConfig = new PropertyConfiguration();
        pConfig.setStringsEncoding(enc);

        Endpoint primary = new Endpoint("stat_primary", curPrimaryHost, curPrimaryPort, pConfig);
        boolean backupConfigured = notBlank(curBackupHost) && curBackupPort > 0;
        boolean backupReachable = backupConfigured && isTcpReachable(curBackupHost, curBackupPort, probeMs);
        Endpoint backup = backupReachable ? new Endpoint("stat_backup", curBackupHost, curBackupPort, pConfig) : null;

        StatServerProtocol proto = new StatServerProtocol(primary);
        proto.setClientName(notBlank(curClientName) ? curClientName : "CallInfraPortal");

        proto.setMessageHandler(msg -> handleIncomingMessage(msg));
        proto.addChannelListener(new ChannelListener() {
            @Override
            public void onChannelOpened(EventObject event) {
                lastError = "";
                log.info("Stat Server channel opened: {}", proto.getEndpoint());
                worker.submit(() -> reRegisterAllOn(proto));
            }

            @Override
            public void onChannelClosed(ChannelClosedEvent event) {
                String cause = event != null && event.getCause() != null ? event.getCause().getMessage() : "Closed";
                log.warn("Stat Server channel closed: {}", cause);
                if (notBlank(cause)) lastError = cause;
            }

            @Override
            public void onChannelError(ChannelErrorEvent event) {
                String msg = event != null && event.getCause() != null ? event.getCause().getMessage() : "ChannelError";
                log.error("Stat Server channel error: {}", msg);
                lastError = msg;
            }
        });

        WarmStandbyService ws = null;
        if (backup != null) {
            WarmStandbyConfiguration wsCfg = new WarmStandbyConfiguration(primary, backup);
            wsCfg.setTimeout(3000);
            wsCfg.setAttempts((short) 2);
            wsCfg.setSwitchovers((short) 2);
            wsCfg.setFirstReconnectTimeout(800);
            ws = new WarmStandbyService(proto);
            ws.applyConfiguration(wsCfg);
            ws.start();
        }

        try {
            if (!isTcpReachable(curPrimaryHost, curPrimaryPort, probeMs)) {
                throw new IllegalStateException("Primary StatServer TCP 연결 초과 (" + curPrimaryHost + ":" + curPrimaryPort + ")");
            }
            proto.open();
        } catch (Exception primaryEx) {
            log.warn("Primary StatServer {}:{} failed: {}", curPrimaryHost, curPrimaryPort, primaryEx.getMessage());
            if (backup != null) {
                try {
                    if (ws != null) ws.stop();
                    proto.setEndpoint(backup);
                    proto.open();
                    if (ws != null) {
                        WarmStandbyConfiguration fb = new WarmStandbyConfiguration(backup, primary);
                        fb.setTimeout(3000);
                        fb.setAttempts((short) 2);
                        fb.setSwitchovers((short) 2);
                        fb.setFirstReconnectTimeout(800);
                        ws.applyConfiguration(fb);
                        ws.start();
                    }
                } catch (Exception backupEx) {
                    lastError = backupEx.getMessage();
                    safeClose(ws, proto);
                    throw backupEx;
                }
            } else {
                lastError = primaryEx.getMessage();
                safeClose(ws, proto);
                throw primaryEx;
            }
        }

        this.protocol = proto;
        this.warmStandby = ws;
        this.lastError = "";
    }

    private void reRegisterAllOn(StatServerProtocol expectedProto) {
        if (this.protocol != expectedProto || expectedProto.getState() != ChannelState.Opened) return;
        specByTag.clear();
        List<SubscriptionSpec> snapshot = new ArrayList<>(registeredSpecs.values());
        log.info("Re-registering {} StatServer metrics...", snapshot.size());
        for (SubscriptionSpec spec : snapshot) {
            if (expectedProto.getState() != ChannelState.Opened) break;
            spec.activeStatisticId = null;
            spec.status = "PENDING";
            sendOpen(expectedProto, spec);
        }
    }

    private void sendOpen(StatServerProtocol proto, SubscriptionSpec spec) {
        try {
            int tag = tagSeq.incrementAndGet();
            spec.currentTag = tag;
            specByTag.put(tag, spec);

            StatisticObject obj = StatisticObject.create(spec.objectId, spec.objectType, spec.tenantName);
            StatisticMetric metric = StatisticMetric.create(spec.statType);
            if (notBlank(spec.timeProfile)) metric.setTimeProfile(spec.timeProfile);
            if (notBlank(spec.timeRange)) metric.setTimeRange(spec.timeRange);
            if (notBlank(spec.filter)) metric.setFilter(spec.filter);

            NotificationMode mode = "Periodical".equalsIgnoreCase(props.getMetrics().getNotifMode())
                    ? NotificationMode.Periodical : NotificationMode.Immediate;
            Notification notif = Notification.create(mode, Math.max(0, props.getMetrics().getNotifFrequencySec()), 0);

            RequestOpenStatistic req = RequestOpenStatistic.create(obj, metric, notif);
            req.setReferenceId(tag);
            req.setTag(tag);
            proto.send(req);
        } catch (Exception ex) {
            spec.status = "ERROR";
            spec.lastError = ex.getMessage();
            for (StatEventListener l : listeners) l.onStatisticError(spec, -1, ex.getMessage());
        }
    }

    private void handleIncomingMessage(Message msg) {
        if (msg instanceof EventInfo) {
            EventInfo ei = (EventInfo) msg;
            SubscriptionSpec spec = findSpec(ei.getTag(), ei.getReferenceId());
            if (spec == null) return;
            if (spec.activeStatisticId == null) {
                spec.activeStatisticId = spec.currentTag;
                spec.status = "OPENED";
                for (StatEventListener l : listeners) l.onStatisticOpened(spec, spec.activeStatisticId);
            }
            for (StatEventListener l : listeners) l.onEventInfo(spec, ei);
        } else if (msg instanceof EventStatisticOpened) {
            EventStatisticOpened eso = (EventStatisticOpened) msg;
            SubscriptionSpec spec = findSpec(eso.getTag(), eso.getReferenceId());
            if (spec == null) return;
            spec.activeStatisticId = spec.currentTag;
            spec.status = "OPENED";
            spec.lastError = "";
            for (StatEventListener l : listeners) l.onStatisticOpened(spec, spec.activeStatisticId);
        } else if (msg instanceof EventError) {
            EventError ee = (EventError) msg;
            SubscriptionSpec spec = findSpec(ee.getTag(), ee.getReferenceId());
            if (spec == null) return;
            spec.status = "ERROR";
            spec.lastError = ee.getStringValue() != null ? ee.getStringValue() : ("Error#" + ee.getIntValue());
            for (StatEventListener l : listeners) {
                l.onStatisticError(spec, ee.getIntValue() != null ? ee.getIntValue() : -1, spec.lastError);
            }
        } else if (msg instanceof EventStatisticClosed) {
            EventStatisticClosed esc = (EventStatisticClosed) msg;
            SubscriptionSpec spec = findSpec(esc.getTag(), esc.getReferenceId());
            if (spec != null) {
                spec.activeStatisticId = null;
            }
        }
    }

    private SubscriptionSpec findSpec(Integer tag, Integer refId) {
        if (tag != null && tag > 0) {
            SubscriptionSpec s = specByTag.get(tag);
            if (s != null) return s;
        }
        if (refId != null && refId > 0) {
            return specByTag.get(refId);
        }
        return null;
    }

    private void closeAllActiveStatisticsOnChannel() {
        StatServerProtocol p = this.protocol;
        if (p == null || p.getState() != ChannelState.Opened) return;
        for (SubscriptionSpec s : registeredSpecs.values()) {
            Integer sid = s.activeStatisticId;
            if (sid != null) {
                try {
                    RequestCloseStatistic req = RequestCloseStatistic.create();
                    req.setStatisticId(sid);
                    p.send(req);
                } catch (Exception ignored) {}
                s.activeStatisticId = null;
                s.status = "CLOSED";
            }
        }
    }

    private void closeInternal() {
        safeClose(this.warmStandby, this.protocol);
        this.warmStandby = null;
        this.protocol = null;
        this.specByTag.clear();
    }

    private static void safeClose(WarmStandbyService ws, StatServerProtocol proto) {
        if (ws != null) {
            try { ws.stop(); } catch (Exception ignored) {}
        }
        if (proto != null) {
            try {
                if (proto.getState() != ChannelState.Closed) proto.close();
            } catch (Exception ignored) {}
        }
    }

    private static boolean isTcpReachable(String host, int port, int timeoutMs) {
        if (!notBlank(host) || port <= 0) return false;
        try (Socket socket = new Socket()) {
            socket.connect(new InetSocketAddress(host.trim(), port), timeoutMs);
            return true;
        } catch (Exception ex) {
            return false;
        }
    }

    private static String str(Object o) { return o == null ? "" : String.valueOf(o); }
    private static boolean notBlank(String s) { return s != null && !s.trim().isEmpty(); }
    private static Integer toInt(Object o) {
        if (o == null) return null;
        try { return Integer.parseInt(String.valueOf(o).trim()); } catch (Exception e) { return null; }
    }
    private static Double toDouble(Object o) {
        if (o == null) return null;
        try { return Double.parseDouble(String.valueOf(o).trim()); } catch (Exception e) { return null; }
    }
}
