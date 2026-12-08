package com.gcti.portal.dto;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

public class UnusedResourceDtos {

    public static class UnusedStageRuleDto {
        public String id = "";
        public String label = "";
        public int minDays = 0;
        public String color = "#64748b";

        public UnusedStageRuleDto() {}

        public UnusedStageRuleDto(String id, String label, int minDays, String color) {
            this.id = id;
            this.label = label;
            this.minDays = minDays;
            this.color = color;
        }
    }

    public static class UnusedPolicyDto {
        public int recseeBackfillDays = 180;
        public int apBackfillDays = 90;
        public int incrementalLookbackDays = 3;
        public boolean enableRecseeDb = true;
        public boolean enableApApi = true;
        public boolean enableStatAccumulate = true;
        public boolean autoSyncEnabled = true;
        public int autoSyncHour = 4;
        public int autoSyncMinute = 0;
        public String apBackfillSince = "";
        public List<UnusedStageRuleDto> stages = new ArrayList<>();
    }

    public static class RecseeDbTestRequest {
        public String host;
        public Integer port;
        public String database;
        public String username;
        public String password;
        public Integer statementTimeoutMs;
    }

    public static class RecseeDbTestResponse {
        public boolean ok;
        public String host = "";
        public int port = 5432;
        public String database = "";
        public String latestRecDate = "";
        public int activeExts3d;
        public int registeredChannels;
        public String summary = "";
        public String error = "";
        public double elapsedSeconds;
    }

    public static class UnusedSyncRequest {
        public String mode = "INCREMENTAL"; // INCREMENTAL | FULL_BACKFILL | CENTER_AP
        public String customerName = "";
    }

    public static class UnusedSyncRunDto {
        public long id;
        public String syncMode = "";
        public String triggeredBy = "";
        public String startedAt = "";
        public String finishedAt = "";
        public String status = "";
        public int recseeExtsCount;
        public int apCentersOk;
        public int apCentersSkip;
        public int apCentersErr;
        public int apAgentsCount;
        public int statAgentsCount;
        public int totalResources;
        public String summary = "";
        public Map<String, Object> details = new LinkedHashMap<>();
    }

    public static class UnusedSyncStatusResponse {
        public boolean running;
        public String currentPhase = "";
        public int progressPercent;
        public String progressMessage = "";
        public boolean recseeDbConfigured;
        public boolean apConfigured;
        public String lastSyncAt = "";
        public String lastSyncMode = "";
        public String lastSyncStatus = "";
        public String lastSyncSummary = "";
        public List<UnusedSyncRunDto> recentRuns = new ArrayList<>();
    }

    public static class UnusedResourceItemDto {
        public long id;
        public String resourceType = ""; // EXT | AGENT
        public String customerName = "";
        public String resourceKey = "";
        public String displayName = "";
        public String extNum = "";
        public String ctiLoginId = "";
        public String apAgentId = "";
        public String personEmpId = "";
        public String personUsername = "";
        public List<String> sources = new ArrayList<>();
        public String lastRecAt = "";
        public int recCountWindow;
        public String lastApLoginAt = "";
        public int apLoginWindow;
        public String lastCtiSeenAt = "";
        public String lastActiveAt = "";
        public int idleDays;
        public int capDays = 180;
        public boolean overCap;
        public boolean recentlyCreated;
        public String idleLabel = "";
        public String stageId = "";
        public String stageLabel = "";
        public String stageColor = "#64748b";
        public String updatedAt = "";
    }

    public static class UnusedPreviewResponse {
        public List<UnusedResourceItemDto> items = new ArrayList<>();
        public int totalTracked;
        public int longIdleCount;
        public int reclaimCount;
        public String lastSyncAt = "";
        public boolean syncRunning;
        public String syncProgressMessage = "";
        public UnusedPolicyDto policy = new UnusedPolicyDto();
    }

    public static class UnusedItemsResponse {
        public List<UnusedResourceItemDto> items = new ArrayList<>();
        public int totalCount;
        public Map<String, Integer> stageCounts = new LinkedHashMap<>();
        public Map<String, Integer> typeCounts = new LinkedHashMap<>();
        public List<String> customers = new ArrayList<>();
        public String lastSyncAt = "";
        public boolean syncRunning;
        public UnusedPolicyDto policy = new UnusedPolicyDto();
    }

    public static class UnusedLookupMapRequest {
        public String customerName = "";
        public List<String> extNums = new ArrayList<>();
        public List<String> agentKeys = new ArrayList<>();
    }

    public static class UnusedLookupMapResponse {
        public Map<String, UnusedResourceItemDto> byExt = new LinkedHashMap<>();
        public Map<String, UnusedResourceItemDto> byAgent = new LinkedHashMap<>();
        public String lastSyncAt = "";
        public UnusedPolicyDto policy = new UnusedPolicyDto();
    }

    public static class UnusedPurgeDeletedRequest {
        public String customerName = "";
        public List<String> extNums = new ArrayList<>();
        public List<String> ctiLoginIds = new ArrayList<>();
        public List<String> apAgentIds = new ArrayList<>();
        public List<String> personEmpIds = new ArrayList<>();
        public List<Long> summaryIds = new ArrayList<>();
    }
}
