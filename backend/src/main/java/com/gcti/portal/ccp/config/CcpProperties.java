package com.gcti.portal.ccp.config;

import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "ccp")
public class CcpProperties {

    private Verify verify = new Verify();
    private StatServer statServer = new StatServer();
    private Metrics metrics = new Metrics();
    private StatTypes statTypes = new StatTypes();
    private Thresholds thresholds = new Thresholds();
    private Map<Integer, String> reasonLabels = defaultReasonLabels();

    public Verify getVerify() { return verify; }
    public void setVerify(Verify verify) { this.verify = verify; }
    public StatServer getStatServer() { return statServer; }
    public void setStatServer(StatServer statServer) { this.statServer = statServer; }
    public Metrics getMetrics() { return metrics; }
    public void setMetrics(Metrics metrics) { this.metrics = metrics; }
    public StatTypes getStatTypes() { return statTypes; }
    public void setStatTypes(StatTypes statTypes) { this.statTypes = statTypes; }
    public Thresholds getThresholds() { return thresholds; }
    public void setThresholds(Thresholds thresholds) { this.thresholds = thresholds; }
    public Map<Integer, String> getReasonLabels() { return reasonLabels; }
    public void setReasonLabels(Map<Integer, String> reasonLabels) {
        if (reasonLabels != null && !reasonLabels.isEmpty()) {
            this.reasonLabels = new LinkedHashMap<>(reasonLabels);
        }
    }

    public static Map<Integer, String> defaultReasonLabels() {
        Map<Integer, String> m = new LinkedHashMap<>();
        m.put(1, "휴식");
        m.put(2, "식사");
        m.put(3, "교육");
        m.put(4, "회의");
        m.put(5, "프리뷰");
        return m;
    }

    public static class Verify {
        private boolean enabled = false;
        public boolean isEnabled() { return enabled; }
        public void setEnabled(boolean enabled) { this.enabled = enabled; }
    }

    public static class StatServer {
        private String primaryHost = "10.62.130.67";
        private int primaryPort = 3390;
        private String backupHost = "10.62.130.68";
        private int backupPort = 3390;
        private String clientName = "CallInfraPortal";
        private String tenantName = "Environment";
        private String stringsEncoding = "euc-kr";
        private boolean autoConnectOnStartup = true;
        private int tcpProbeTimeoutMs = 1500;

        public String getPrimaryHost() { return primaryHost; }
        public void setPrimaryHost(String primaryHost) { this.primaryHost = primaryHost; }
        public int getPrimaryPort() { return primaryPort; }
        public void setPrimaryPort(int primaryPort) { this.primaryPort = primaryPort; }
        public String getBackupHost() { return backupHost; }
        public void setBackupHost(String backupHost) { this.backupHost = backupHost; }
        public int getBackupPort() { return backupPort; }
        public void setBackupPort(int backupPort) { this.backupPort = backupPort; }
        public String getClientName() { return clientName; }
        public void setClientName(String clientName) { this.clientName = clientName; }
        public String getTenantName() { return tenantName; }
        public void setTenantName(String tenantName) { this.tenantName = tenantName; }
        public String getStringsEncoding() { return stringsEncoding; }
        public void setStringsEncoding(String stringsEncoding) { this.stringsEncoding = stringsEncoding; }
        public boolean isAutoConnectOnStartup() { return autoConnectOnStartup; }
        public void setAutoConnectOnStartup(boolean autoConnectOnStartup) { this.autoConnectOnStartup = autoConnectOnStartup; }
        public int getTcpProbeTimeoutMs() { return tcpProbeTimeoutMs; }
        public void setTcpProbeTimeoutMs(int tcpProbeTimeoutMs) { this.tcpProbeTimeoutMs = tcpProbeTimeoutMs; }
    }

    public static class Metrics {
        private String timeProfile = "Default";
        private String slaTimeRange = "Range0-20";
        private String nrReasonFilterPrefix = "nrReasonCode";
        private String notifMode = "Immediate";
        private int notifFrequencySec = 0;
        private long streamIntervalMs = 750;
        private int heartbeatSeconds = 15;
        private int tier2GraceSeconds = 60;
        private boolean excludeTestCenters = true;

        public String getTimeProfile() { return timeProfile; }
        public void setTimeProfile(String timeProfile) { this.timeProfile = timeProfile; }
        public String getSlaTimeRange() { return slaTimeRange; }
        public void setSlaTimeRange(String slaTimeRange) { this.slaTimeRange = slaTimeRange; }
        public String getNrReasonFilterPrefix() { return nrReasonFilterPrefix; }
        public void setNrReasonFilterPrefix(String nrReasonFilterPrefix) { this.nrReasonFilterPrefix = nrReasonFilterPrefix; }
        public String getNotifMode() { return notifMode; }
        public void setNotifMode(String notifMode) { this.notifMode = notifMode; }
        public int getNotifFrequencySec() { return notifFrequencySec; }
        public void setNotifFrequencySec(int notifFrequencySec) { this.notifFrequencySec = notifFrequencySec; }
        public long getStreamIntervalMs() { return streamIntervalMs; }
        public void setStreamIntervalMs(long streamIntervalMs) { this.streamIntervalMs = streamIntervalMs; }
        public int getHeartbeatSeconds() { return heartbeatSeconds; }
        public void setHeartbeatSeconds(int heartbeatSeconds) { this.heartbeatSeconds = heartbeatSeconds; }
        public int getTier2GraceSeconds() { return tier2GraceSeconds; }
        public void setTier2GraceSeconds(int tier2GraceSeconds) { this.tier2GraceSeconds = tier2GraceSeconds; }
        public boolean isExcludeTestCenters() { return excludeTestCenters; }
        public void setExcludeTestCenters(boolean excludeTestCenters) { this.excludeTestCenters = excludeTestCenters; }
    }

    public static class StatTypes {
        private String loggedIn = "CurrNumberAgentsLoggedIn";
        private String wait = "CurrNumberAgentsInWaitStatus";
        private String onCall = "CurrNumberAgentsOnCallStatus";
        private String acw = "CurrNumberAgentsInWorkStatus";
        private String notReady = "CurrNumberAgentsInNotReadyStatus";
        private String inboundCalls = "Total_Calls_Inbound";
        private String outboundCalls = "Total_Calls_Outbound";
        private String inboundTalkTime = "Total_Talk_Time_Inbound";
        private String workTime = "Total_Work_Time";
        private String notReadyTime = "Total_Not_Ready_Time";
        private String loginTime = "Total_Login_Time";
        private String waitingCalls = "CurrNumberWaitingCalls";
        private String maxWaitTime = "CurrMaxCallWaitingTime";
        private String enteredCalls = "Total_Calls_Entered";
        private String answeredCalls = "Total_Calls_Answered";
        private String abandonedCalls = "Total_Calls_Abandoned";
        private String serviceFactor = "ServiceFactor";
        private String agentState = "CurrentExAgentState";

        public String getLoggedIn() { return loggedIn; }
        public void setLoggedIn(String loggedIn) { this.loggedIn = loggedIn; }
        public String getWait() { return wait; }
        public void setWait(String wait) { this.wait = wait; }
        public String getOnCall() { return onCall; }
        public void setOnCall(String onCall) { this.onCall = onCall; }
        public String getAcw() { return acw; }
        public void setAcw(String acw) { this.acw = acw; }
        public String getNotReady() { return notReady; }
        public void setNotReady(String notReady) { this.notReady = notReady; }
        public String getInboundCalls() { return inboundCalls; }
        public void setInboundCalls(String inboundCalls) { this.inboundCalls = inboundCalls; }
        public String getOutboundCalls() { return outboundCalls; }
        public void setOutboundCalls(String outboundCalls) { this.outboundCalls = outboundCalls; }
        public String getInboundTalkTime() { return inboundTalkTime; }
        public void setInboundTalkTime(String inboundTalkTime) { this.inboundTalkTime = inboundTalkTime; }
        public String getWorkTime() { return workTime; }
        public void setWorkTime(String workTime) { this.workTime = workTime; }
        public String getNotReadyTime() { return notReadyTime; }
        public void setNotReadyTime(String notReadyTime) { this.notReadyTime = notReadyTime; }
        public String getLoginTime() { return loginTime; }
        public void setLoginTime(String loginTime) { this.loginTime = loginTime; }
        public String getWaitingCalls() { return waitingCalls; }
        public void setWaitingCalls(String waitingCalls) { this.waitingCalls = waitingCalls; }
        public String getMaxWaitTime() { return maxWaitTime; }
        public void setMaxWaitTime(String maxWaitTime) { this.maxWaitTime = maxWaitTime; }
        public String getEnteredCalls() { return enteredCalls; }
        public void setEnteredCalls(String enteredCalls) { this.enteredCalls = enteredCalls; }
        public String getAnsweredCalls() { return answeredCalls; }
        public void setAnsweredCalls(String answeredCalls) { this.answeredCalls = answeredCalls; }
        public String getAbandonedCalls() { return abandonedCalls; }
        public void setAbandonedCalls(String abandonedCalls) { this.abandonedCalls = abandonedCalls; }
        public String getServiceFactor() { return serviceFactor; }
        public void setServiceFactor(String serviceFactor) { this.serviceFactor = serviceFactor; }
        public String getAgentState() { return agentState; }
        public void setAgentState(String agentState) { this.agentState = agentState; }
    }

    public static class Thresholds {
        private int warnWaitingCalls = 3;
        private int warnMaxWaitSeconds = 30;
        private double warnSlaPercent = 85.0;

        public int getWarnWaitingCalls() { return warnWaitingCalls; }
        public void setWarnWaitingCalls(int warnWaitingCalls) { this.warnWaitingCalls = warnWaitingCalls; }
        public int getWarnMaxWaitSeconds() { return warnMaxWaitSeconds; }
        public void setWarnMaxWaitSeconds(int warnMaxWaitSeconds) { this.warnMaxWaitSeconds = warnMaxWaitSeconds; }
        public double getWarnSlaPercent() { return warnSlaPercent; }
        public void setWarnSlaPercent(double warnSlaPercent) { this.warnSlaPercent = warnSlaPercent; }
    }
}
