package com.gcti.portal.dto;

import com.fasterxml.jackson.annotation.JsonAlias;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import java.util.ArrayList;
import java.util.List;

public final class GenesysHolidayDtos {

    private GenesysHolidayDtos() {}

    public static class InternalCenterDto {
        public String centerCode = "";
        public String centerName = "";
        public String location = "";
        public boolean hasAp;
        public String apUrl = "";
        public boolean apEnabled;
        public boolean useIvr;
        public boolean inDialPlan;
        public String note = "";
    }

    public static class InternalCentersResponse {
        public int totalCount;
        public int apCount;
        public List<InternalCenterDto> centers = new ArrayList<>();
    }

    public static class StatTableSummaryDto {
        public int dbid;
        public String name = "";
        public String type = "";
        public String state = "";
        public int statDayCount;
        public List<Integer> statDayDbids = new ArrayList<>();
    }

    public static class StatDayEntryDto {
        public int dbid;
        public String name = "";
        public String date = "";           // YYYYMMDD (KST)
        public String formattedDate = "";  // YYYY-MM-DD (KST)
        public String desc = "";
        public String state = "";
        public int startTime;
        public int endTime;
        public boolean isDayOfWeek;
    }

    public static class TableHolidayItemDto {
        public String tableName = "";
        public int tableDbid;
        public String tableType = "";
        public String tableState = "";
        public List<StatDayEntryDto> days = new ArrayList<>();
    }

    public static class GenesysHolidaysResponse {
        public boolean connected;
        public String year = "all";
        public List<String> availableYears = new ArrayList<>();
        public List<TableHolidayItemDto> tables = new ArrayList<>();
        public List<StatDayEntryDto> allStatDays = new ArrayList<>();
        public List<String> statTableNames = new ArrayList<>();
        public String message = "";
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class GenesysHolidaySyncItemRequest {
        public String date = "";
        @JsonAlias({"desc", "holiday_desc", "holidayName"})
        public String name = "";
        @JsonAlias({"enabled_stat_tables"})
        public List<String> enabledStatTables = new ArrayList<>();
        @JsonAlias({"disabled_stat_tables"})
        public List<String> disabledStatTables = new ArrayList<>();
        @JsonAlias({"auto_create_missing_tables"})
        public Boolean autoCreateMissingTables;
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class GenesysHolidaySyncRequest {
        // Single-date compatibility fields
        public String date = "";
        @JsonAlias({"desc", "holiday_desc", "holidayName"})
        public String name = "";
        @JsonAlias({"enabled_stat_tables"})
        public List<String> enabledStatTables = new ArrayList<>();
        @JsonAlias({"disabled_stat_tables"})
        public List<String> disabledStatTables = new ArrayList<>();
        @JsonAlias({"auto_create_missing_tables"})
        public Boolean autoCreateMissingTables;
        // Multi-date batch field
        public List<GenesysHolidaySyncItemRequest> items = new ArrayList<>();
        public String memo = "";
    }

    public static class TableSyncOutcomeDto {
        public String date = "";
        public String tableName = "";
        public String action = "";       // ADD | REMOVE
        public String status = "";       // OK | SKIPPED | FAILED
        public boolean createdTable;
        public Integer statDayDbid;
        public String statDayName = "";
        public String message = "";
    }

    public static class GenesysHolidaySyncResponse {
        public boolean ok;
        public boolean partial;
        public int total;
        public int succeeded;
        public int skipped;
        public int failed;
        public List<TableSyncOutcomeDto> results = new ArrayList<>();
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class CleanupConfigDto {
        public boolean enabled = false;
        @JsonAlias({"retention_days"})
        public int retentionDays = 365;
        @JsonAlias({"last_run_at"})
        public String lastRunAt = "";
        @JsonAlias({"last_run_status"})
        public String lastRunStatus = "";
        @JsonAlias({"last_deleted_count"})
        public int lastDeletedCount = 0;
        @JsonAlias({"last_message"})
        public String lastMessage = "";
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class CleanupExecuteRequest {
        @JsonAlias({"older_than_days"})
        public Integer olderThanDays;
        @JsonAlias({"dry_run"})
        public Boolean dryRun;
    }

    public static class CleanupCandidateDto {
        public int dbid;
        public String name = "";
        public String date = "";
        public String formattedDate = "";
        public List<String> linkedTables = new ArrayList<>();
    }

    public static class CleanupExecuteResponse {
        public boolean dryRun;
        public int olderThanDays;
        public String cutoffDate = "";
        public int candidateCount;
        public int detachedTableCount;
        public int deletedDayCount;
        public int failedCount;
        public List<CleanupCandidateDto> candidates = new ArrayList<>();
        public List<String> errors = new ArrayList<>();
    }

    public static class StatDayDetailDto {
        public int dbid;
        public String name = "";
        public String date = "";           // YYYYMMDD (KST)
        public String formattedDate = "";  // YYYY-MM-DD (KST)
        public String desc = "";
        public String state = "";          // CFGEnabled | CFGDisabled
        public boolean enabled;
        public int startTime;
        public int endTime;
        public boolean isDayOfWeek;
        public boolean studioManaged;
        public int linkedTableCount;
        public List<String> linkedTables = new ArrayList<>();
    }

    public static class StatDayListResponse {
        public boolean connected;
        public String year = "all";
        public int totalCount;
        public List<String> availableYears = new ArrayList<>();
        public List<StatDayDetailDto> items = new ArrayList<>();
        public String message = "";
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class StatDayUpsertRequest {
        public String name = "";
        public String date = "";
        @JsonAlias({"memo", "holiday_desc"})
        public String desc = "";
        public Boolean enabled;
    }

    public static class StatDayDeleteResponse {
        public boolean ok;
        public int dbid;
        public String name = "";
        public List<String> detachedTables = new ArrayList<>();
        public String message = "";
    }
}
