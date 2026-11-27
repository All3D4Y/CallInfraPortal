package com.gcti.portal.ccp.dto;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

public class CcpDtos {

    public static class CenterMappingDto {
        public String customerName = "";
        public String location = "";
        public String apUrl = "";
        public String primaryAgentGroup = "";
        public List<String> agentGroups = new ArrayList<>();
        public List<String> routePoints = new ArrayList<>();
        public List<String> virtQueues = new ArrayList<>();
        public List<String> primaryCallObjects = new ArrayList<>();
        public int configuredAgentCount;
        public boolean autoMatched;
        public boolean overridden;
    }

    public static class CcpCenterSummaryDto {
        public String customerName = "";
        public String location = "";
        public String apUrl = "";
        public String primaryAgentGroup = "";
        public List<String> agentGroups = new ArrayList<>();
        public List<String> queueObjects = new ArrayList<>();

        public int waitingCalls;
        public long maxWaitTimeSec;
        public long maxWaitEstimatedAtMs;

        public int configuredAgents;
        public int loggedInAgents;
        public int waitAgents;
        public int onCallAgents;
        public int acwAgents;
        public int notReadyAgents;
        public Map<String, Integer> reasonCounts = new LinkedHashMap<>();

        public long enteredCalls;
        public long answeredCalls;
        public long abandonedCalls;
        public long inboundCalls;
        public long outboundCalls;
        public long inboundTalkTimeSec;
        public long workTimeSec;
        public long loginTimeSec;
        public long notReadyTimeSec;

        public double answerRatePercent;
        public double abandonRatePercent;
        public double ahtSeconds;
        public double slaPercent;

        public boolean alertWaiting;
        public boolean alertWaitTime;
        public boolean alertSla;
        public long updatedAtMs;
    }

    public static class CcpQueueMetricDto {
        public String objectId = "";
        public String objectType = "";
        public String label = "";
        public boolean primaryForCenter;
        public int waitingCalls;
        public long maxWaitTimeSec;
        public long enteredCalls;
        public long answeredCalls;
        public long abandonedCalls;
        public double serviceFactorPercent;
        public double answerRatePercent;
        public long updatedAtMs;
    }

    public static class CcpAgentMetricDto {
        public String employeeId = "";
        public String name = "";
        public String loginId = "";
        public String placeId = "";
        public String dnId = "";
        public List<String> agentGroups = new ArrayList<>();
        public int statusCode;
        public String statusName = "LoggedOut";
        public String statusLabelKo = "로그아웃";
        public Integer reasonCode;
        public String reasonLabelKo = "";
        public long stateChangedAtEpoch;
        public String dnis = "";
        public String ani = "";
        public long updatedAtMs;
    }

    public static class CcpCenterDetailDto {
        public CcpCenterSummaryDto summary = new CcpCenterSummaryDto();
        public List<CcpQueueMetricDto> queues = new ArrayList<>();
        public List<CcpAgentMetricDto> agents = new ArrayList<>();
        public boolean tier2Active;
        public int viewerCount;
        public long updatedAtMs;
    }

    public static class CcpGlobalTotalsDto {
        public int activeCentersCount;
        public int alertCentersCount;
        public int totalWaitingCalls;
        public long maxWaitTimeSec;
        public int totalLoggedInAgents;
        public int totalWaitAgents;
        public int totalOnCallAgents;
        public int totalAcwAgents;
        public int totalNotReadyAgents;
        public long totalEnteredCalls;
        public long totalAnsweredCalls;
        public long totalAbandonedCalls;
        public double avgSlaPercent;
        public double avgAnswerRatePercent;
    }

    public static class CcpSummaryResponse {
        public boolean statServerConnected;
        public String activeEndpoint = "";
        public String channelState = "Closed";
        public String tenantName = "";
        public boolean restrictedToAssigned;
        public List<String> assignedCustomers = new ArrayList<>();
        public Map<Integer, String> reasonLabels = new LinkedHashMap<>();
        public Map<String, Object> thresholds = new LinkedHashMap<>();
        public CcpGlobalTotalsDto globalTotals = new CcpGlobalTotalsDto();
        public List<CcpCenterSummaryDto> centers = new ArrayList<>();
        public long updatedAtMs;
    }

    public static class CcpStreamEventDto {
        public String type = "SNAPSHOT";
        public String customerName = "";
        public CcpSummaryResponse summary;
        public CcpCenterDetailDto centerDetail;
        public String statusMessage = "";
        public long updatedAtMs;
    }

    public static class CcpMappingOverrideDto {
        public String customerName = "";
        public String primaryAgentGroup = "";
        public List<String> agentGroups = new ArrayList<>();
        public List<String> routePoints = new ArrayList<>();
        public List<String> virtQueues = new ArrayList<>();
        public Boolean excluded;
    }

    public static class CcpRawMetricSnapshot {
        public String key = "";
        public String tier = "";
        public String customerName = "";
        public String objectId = "";
        public String objectType = "";
        public String statType = "";
        public String timeProfile = "";
        public String timeRange = "";
        public String filter = "";
        public Integer statisticId;
        public String status = "PENDING";
        public String lastError = "";
        public Integer intValue;
        public String stringValue = "";
        public Integer intervalLength;
        public Integer serverTimestamp;
        public String rawStateSummary = "";
        public long updatedAtMs;
    }
}
