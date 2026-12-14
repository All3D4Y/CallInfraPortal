package com.gcti.portal.dto;

import java.util.ArrayList;
import java.util.List;

public class UsageDtos {

    public static class HeartbeatRequest {
        public String mode;          // CCP_TAB | CCP_PIP | CCP_WIDGET | PORTAL_ACTIVE
        public String customerName;
        public Integer deltaSeconds;
        public Boolean streamOk;     // nullable; set for CCP modes
    }

    public static class FeatureEventRequest {
        public String category;      // CCP | MENU | SELF_SERVICE | STREAM
        public String eventType;     // e.g. CCP_LAUNCH_PIP, CCP_LAUNCH_WIDGET, CCP_OPEN_DETAIL, MENU_VISIT
        public String targetKey;     // e.g. tab id, feature sub-key
        public String customerName;
        public Integer count;
    }

    public static class UsageKpiDto {
        public int registeredUsers;
        public int activeUsers;
        public int ccpActiveUsers;
        public double adoptionRatePercent;
        public double retentionRatePercent;
        public double avgDau;
        public int todayDau;
        public int totalCcpMinutes;
        public double avgDailyCcpMinutesPerUser;
        public int totalPortalMinutes;
        public double pipWidgetSharePercent;
        public double streamUptimePercent; // -1 if no samples
        public int streamSampleCount;
        public int selfServiceActionCount;
        public int totalLoginCount;
        public int featureEventCount;
        public int editRequestTotal;
        public int editRequestApproved;
        public double editRequestAvgLeadMinutes; // -1 if none
    }

    public static class DailyTrendRow {
        public String date;
        public int activeUsers;
        public int ccpUsers;
        public int ccpTabMinutes;
        public int ccpPipMinutes;
        public int ccpWidgetMinutes;
        public int portalMinutes;
        public int loginCount;
        public int featureEvents;
    }

    public static class HourlyActivityRow {
        public int hour; // 0..23 KST
        public int userDays;
        public int ccpUserDays;
    }

    public static class ModeBreakdownRow {
        public String mode;
        public String label;
        public int minutes;
        public double sharePercent;
        public int users;
        public int heartbeats;
    }

    public static class FeatureBreakdownRow {
        public String category;
        public String eventType;
        public String targetKey;
        public String label;
        public int count;
        public int uniqueUsers;
    }

    public static class CenterBreakdownRow {
        public String customerName;
        public int activeUsers;
        public int activeDays;
        public int ccpMinutes;
        public int pipWidgetMinutes;
        public int portalMinutes;
        public int featureEvents;
        public int loginCount;
    }

    public static class UserBreakdownRow {
        public String username;
        public String displayName;
        public String role;
        public List<String> assignedCenters = new ArrayList<>();
        public int activeDays;
        public int ccpMinutes;
        public int pipMinutes;
        public int widgetMinutes;
        public int tabMinutes;
        public int portalMinutes;
        public int loginCount;
        public int featureEvents;
        public String lastActiveAt = "";
    }

    public static class UsageSummaryResponse {
        public String fromDate;
        public String toDate;
        public String roleScope;
        public String customerFilter;
        public int daysInRange;
        public String generatedAt;
        public UsageKpiDto kpi = new UsageKpiDto();
        public List<DailyTrendRow> dailyTrend = new ArrayList<>();
        public List<HourlyActivityRow> hourlyDistribution = new ArrayList<>();
        public List<ModeBreakdownRow> modeBreakdown = new ArrayList<>();
        public List<FeatureBreakdownRow> featureBreakdown = new ArrayList<>();
        public List<CenterBreakdownRow> centerBreakdown = new ArrayList<>();
        public List<UserBreakdownRow> userBreakdown = new ArrayList<>();
        public List<String> availableCustomers = new ArrayList<>();
    }
}
