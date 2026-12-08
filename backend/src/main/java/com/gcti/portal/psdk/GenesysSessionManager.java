package com.gcti.portal.psdk;

import com.genesyslab.platform.applicationblocks.com.ConfServiceFactory;
import com.genesyslab.platform.applicationblocks.com.IConfService;
import com.genesyslab.platform.applicationblocks.warmstandby.WarmStandbyConfiguration;
import com.genesyslab.platform.applicationblocks.warmstandby.WarmStandbyService;
import com.genesyslab.platform.applicationblocks.warmstandby.WarmStandbyState;
import com.genesyslab.platform.commons.connection.configuration.PropertyConfiguration;
import com.genesyslab.platform.commons.protocol.ChannelClosedEvent;
import com.genesyslab.platform.commons.protocol.ChannelErrorEvent;
import com.genesyslab.platform.commons.protocol.ChannelListener;
import com.genesyslab.platform.commons.protocol.ChannelState;
import com.genesyslab.platform.commons.protocol.Endpoint;
import com.genesyslab.platform.configuration.protocol.ConfServerProtocol;
import com.gcti.portal.config.GenesysProperties;
import com.gcti.portal.dto.CommonDtos.ConnectRequest;
import com.gcti.portal.dto.CommonDtos.ConnectResponse;
import com.gcti.portal.dto.CommonDtos.HealthResponse;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.util.EventObject;
import javax.annotation.PostConstruct;
import javax.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

@Component
public class GenesysSessionManager {
    private static final Logger log = LoggerFactory.getLogger(GenesysSessionManager.class);

    private final GenesysProperties props;
    private final Object lock = new Object();

    private String curPrimaryHost;
    private int curPrimaryPort;
    private String curBackupHost;
    private int curBackupPort;
    private String curUserName;
    private String curPassword;
    private String curClientName;

    private ConfServerProtocol protocol;
    private WarmStandbyService warmStandby;
    private IConfService confService;
    private volatile String lastError = "";

    public GenesysSessionManager(GenesysProperties props) {
        this.props = props;
        this.curPrimaryHost = props.getPrimaryHost();
        this.curPrimaryPort = props.getPrimaryPort();
        this.curBackupHost = props.getBackupHost();
        this.curBackupPort = props.getBackupPort();
        this.curUserName = props.getUserName();
        this.curPassword = props.getPassword();
        this.curClientName = props.getClientName();
    }

    @PostConstruct
    public void init() {
        if (props.isAutoConnectOnStartup()) {
            try {
                connect(null);
            } catch (Exception ex) {
                log.warn("Auto-connect on startup failed: {}", ex.getMessage());
            }
        }
    }

    @PreDestroy
    public void shutdown() {
        disconnect();
    }

    public int getTenantDbid() { return props.getTenantDbid(); }
    public int getSwitchDbid() { return props.getSwitchDbid(); }
    public String getSwitchName() { return props.getSwitchName(); }

    public synchronized ConnectRequest getCurrentConfigSnapshot() {
        ConnectRequest c = new ConnectRequest();
        c.primaryHost = curPrimaryHost;
        c.primaryPort = curPrimaryPort;
        c.backupHost = curBackupHost;
        c.backupPort = curBackupPort;
        c.userName = curUserName;
        c.clientName = curClientName;
        return c;
    }

    public void applySettingsWithoutConnect(ConnectRequest req) {
        synchronized (lock) {
            if (req == null) return;
            if (notBlank(req.primaryHost)) curPrimaryHost = req.primaryHost.trim();
            if (req.primaryPort != null && req.primaryPort > 0) curPrimaryPort = req.primaryPort;
            if (req.backupHost != null) curBackupHost = req.backupHost.trim();
            if (req.backupPort != null && req.backupPort >= 0) curBackupPort = req.backupPort;
            if (notBlank(req.userName)) curUserName = req.userName.trim();
            if (req.password != null && !req.password.isEmpty()) curPassword = req.password;
            if (notBlank(req.clientName)) curClientName = req.clientName.trim();
        }
    }

    public ConnectResponse connect(ConnectRequest req) throws Exception {
        synchronized (lock) {
            if (req != null) {
                if (notBlank(req.primaryHost)) curPrimaryHost = req.primaryHost.trim();
                if (req.primaryPort != null && req.primaryPort > 0) curPrimaryPort = req.primaryPort;
                if (req.backupHost != null) curBackupHost = req.backupHost.trim();
                if (req.backupPort != null && req.backupPort >= 0) curBackupPort = req.backupPort;
                if (notBlank(req.userName)) curUserName = req.userName.trim();
                if (req.password != null && !req.password.isEmpty()) curPassword = req.password;
                if (notBlank(req.clientName)) curClientName = req.clientName.trim();
            }

            if (confService != null && protocol != null && protocol.getState() == ChannelState.Opened && req == null) {
                return buildConnectResponse("이미 Config Server에 연결되어 있습니다.");
            }

            closeInternal();
            openInternal();
            return buildConnectResponse("Config Server 연결 성공");
        }
    }

    public void disconnect() {
        synchronized (lock) {
            closeInternal();
            lastError = "";
        }
    }

    public IConfService ensureConnected() throws Exception {
        synchronized (lock) {
            if (confService != null && protocol != null && protocol.getState() == ChannelState.Opened) {
                return confService;
            }
            if (warmStandby != null && protocol != null
                    && (warmStandby.getState() == WarmStandbyState.RECONNECTING || warmStandby.getState() == WarmStandbyState.WAITING)) {
                for (int i = 0; i < 12; i++) {
                    if (protocol.getState() == ChannelState.Opened) {
                        return confService;
                    }
                    Thread.sleep(200);
                }
            }
            closeInternal();
            openInternal();
            return confService;
        }
    }

    public boolean isConnected() {
        synchronized (lock) {
            return confService != null && protocol != null && protocol.getState() == ChannelState.Opened;
        }
    }

    public HealthResponse getHealth() {
        HealthResponse h = new HealthResponse();
        h.tenantDbid = props.getTenantDbid();
        h.switchDbid = props.getSwitchDbid();
        h.switchName = props.getSwitchName();
        synchronized (lock) {
            if (protocol != null) {
                ChannelState st = protocol.getState();
                h.channelState = st != null ? st.toString() : "Unknown";
                h.connected = (st == ChannelState.Opened);
                h.activeEndpoint = protocol.getEndpoint() != null ? protocol.getEndpoint().getUri().toString() : "";
            } else {
                h.channelState = ChannelState.Closed.toString();
                h.connected = false;
                h.activeEndpoint = "";
            }
            h.warmStandbyState = (warmStandby != null && warmStandby.getState() != null)
                    ? warmStandby.getState().toString() : "Stopped";
            h.lastError = lastError;
        }
        return h;
    }

    private void openInternal() throws Exception {
        String enc = notBlank(props.getStringsEncoding()) ? props.getStringsEncoding() : "euc-kr";
        int probeMs = Math.max(500, props.getTcpProbeTimeoutMs());

        PropertyConfiguration pConfig = new PropertyConfiguration();
        pConfig.setStringsEncoding(enc);

        Endpoint primary = new Endpoint("primary", curPrimaryHost, curPrimaryPort, pConfig);
        boolean backupConfigured = notBlank(curBackupHost) && curBackupPort > 0;
        boolean backupReachable = backupConfigured && isTcpReachable(curBackupHost, curBackupPort, probeMs);
        if (backupConfigured && !backupReachable) {
            log.info("Backup Config Server {}:{} unreachable within {}ms -> proceeding with Primary {}:{} only",
                    curBackupHost, curBackupPort, probeMs, curPrimaryHost, curPrimaryPort);
        }
        Endpoint backup = backupReachable
                ? new Endpoint("backup", curBackupHost, curBackupPort, pConfig)
                : null;

        ConfServerProtocol proto = new ConfServerProtocol(primary);
        proto.setUserName(curUserName);
        proto.setUserPassword(curPassword);
        proto.setClientName(curClientName);
        // Important: do NOT force setClientApplicationType(CFGGenericClient) because 'default' app is CFGSCE

        proto.addChannelListener(new ChannelListener() {
            @Override
            public void onChannelOpened(EventObject event) {
                lastError = "";
                log.info("Config Server channel opened: {}", proto.getEndpoint());
            }

            @Override
            public void onChannelClosed(ChannelClosedEvent event) {
                String cause = event != null && event.getCause() != null ? event.getCause().getMessage() : "Closed";
                log.warn("Config Server channel closed: {}", cause);
                if (cause != null && !cause.isEmpty()) lastError = cause;
            }

            @Override
            public void onChannelError(ChannelErrorEvent event) {
                String msg = event != null && event.getCause() != null ? event.getCause().getMessage() : "ChannelError";
                log.error("Config Server channel error: {}", msg);
                lastError = msg;
            }
        });

        IConfService svc = ConfServiceFactory.createConfService(proto);
        WarmStandbyService ws = null;
        if (backup != null) {
            WarmStandbyConfiguration wsCfg = new WarmStandbyConfiguration(primary, backup);
            wsCfg.setTimeout(2000);
            wsCfg.setAttempts((short) 1);
            wsCfg.setSwitchovers((short) 1);
            wsCfg.setFirstReconnectTimeout(500);
            ws = new WarmStandbyService(proto);
            ws.applyConfiguration(wsCfg);
            ws.start();
        }

        try {
            if (!isTcpReachable(curPrimaryHost, curPrimaryPort, probeMs)) {
                throw new IllegalStateException("Primary Config Server TCP 연결 시간 초과 (" + curPrimaryHost + ":" + curPrimaryPort + ")");
            }
            proto.open();
        } catch (Exception primaryEx) {
            log.warn("Primary endpoint {}:{} open failed: {}", curPrimaryHost, curPrimaryPort, primaryEx.getMessage());
            if (backup != null) {
                try {
                    if (ws != null) ws.stop();
                    proto.setEndpoint(backup);
                    proto.open();
                    if (ws != null) {
                        WarmStandbyConfiguration fallbackCfg = new WarmStandbyConfiguration(backup, primary);
                        fallbackCfg.setTimeout(2000);
                        fallbackCfg.setAttempts((short) 1);
                        fallbackCfg.setSwitchovers((short) 1);
                        fallbackCfg.setFirstReconnectTimeout(500);
                        ws.applyConfiguration(fallbackCfg);
                        ws.start();
                    }
                    log.info("Connected via backup endpoint {}:{}", curBackupHost, curBackupPort);
                } catch (Exception backupEx) {
                    lastError = backupEx.getMessage();
                    safeClose(ws, proto, svc);
                    throw new IllegalStateException("Config Server Primary(" + curPrimaryHost + ":" + curPrimaryPort
                            + ") 및 Backup(" + curBackupHost + ":" + curBackupPort + ") 연결 실패: " + backupEx.getMessage(), backupEx);
                }
            } else {
                lastError = primaryEx.getMessage();
                safeClose(ws, proto, svc);
                throw primaryEx;
            }
        }

        if (proto.getState() != ChannelState.Opened) {
            safeClose(ws, proto, svc);
            throw new IllegalStateException("Config Server 연결 상태가 Opened가 아닙니다: " + proto.getState());
        }

        this.protocol = proto;
        this.warmStandby = ws;
        this.confService = svc;
        this.lastError = "";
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

    private void closeInternal() {
        safeClose(this.warmStandby, this.protocol, this.confService);
        this.warmStandby = null;
        this.protocol = null;
        this.confService = null;
    }

    private static void safeClose(WarmStandbyService ws, ConfServerProtocol proto, IConfService svc) {
        if (ws != null) {
            try { ws.stop(); } catch (Exception ignored) {}
        }
        if (proto != null) {
            try {
                if (proto.getState() != ChannelState.Closed) proto.close();
            } catch (Exception ignored) {}
        }
        if (svc != null) {
            try { ConfServiceFactory.releaseConfService(svc); } catch (Exception ignored) {}
        }
    }

    private ConnectResponse buildConnectResponse(String msg) {
        ConnectResponse r = new ConnectResponse();
        r.tenantDbid = props.getTenantDbid();
        r.switchDbid = props.getSwitchDbid();
        r.message = msg;
        if (protocol != null) {
            ChannelState st = protocol.getState();
            r.channelState = st != null ? st.toString() : "Unknown";
            r.connected = (st == ChannelState.Opened);
            r.activeEndpoint = protocol.getEndpoint() != null ? protocol.getEndpoint().getUri().toString() : "";
        }
        if (warmStandby != null && warmStandby.getState() != null) {
            r.warmStandbyState = warmStandby.getState().toString();
        }
        return r;
    }

    private static boolean notBlank(String s) {
        return s != null && !s.trim().isEmpty();
    }
}
