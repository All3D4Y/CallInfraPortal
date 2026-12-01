package com.gcti.portal.dto;

import java.util.ArrayList;
import java.util.List;

public final class TempPermissionDtos {
    private TempPermissionDtos() {}

    public static class TempPermissionRequestDto {
        public long id;
        public String requesterUsername;
        public String requesterDisplayName;
        public String customerName;
        public List<String> allowedFields = new ArrayList<>();
        public String reason;
        public int requestedMinutes;
        public String status;
        public String reviewedBy;
        public String reviewNote;
        public Integer grantedMinutes;
        public String grantedAt;
        public String expiresAt;
        public long remainingSeconds;
        public String revokedAt;
        public String createdAt;
        public String updatedAt;
    }

    public static class TempGrantUserOptionDto {
        public long id;
        public String username;
        public String displayName;
        public String role;
        public String affiliationMajorName = "";
        public String affiliationSubName = "";
        public boolean centerScoped;
        public boolean isActive;
        public List<String> assignedCustomers = new ArrayList<>();
        public boolean restrictToAssigned;
    }

    public static class MyTempPermissionStatusResponse {
        public String customerName;
        public boolean canManageAll;
        public boolean canRequestTempEdit;
        public List<Integer> durationPresets = new ArrayList<>();
        public TempPermissionRequestDto activeGrant;
        public TempPermissionRequestDto pendingRequest;
        public List<TempPermissionRequestDto> recentRequests = new ArrayList<>();
    }

    public static class TempPermissionAdminListResponse {
        public int pendingCount;
        public int activeCount;
        public List<Integer> durationPresets = new ArrayList<>();
        public List<TempPermissionRequestDto> items = new ArrayList<>();
        public List<TempGrantUserOptionDto> users = new ArrayList<>();
        public List<String> customers = new ArrayList<>();
    }

    public static class PendingCountResponse {
        public int pendingCount;
        public int activeCount;
    }

    public static class CreateTempPermissionRequest {
        public String customerName;
        public String reason;
        public Integer requestedMinutes;
    }

    public static class ApproveTempPermissionRequest {
        public Integer durationMinutes;
        public String reviewNote;
    }

    public static class RejectTempPermissionRequest {
        public String reviewNote;
    }

    public static class ModifyTempGrantDurationRequest {
        public Integer durationMinutes;
        public String mode;
        public String reviewNote;
    }

    public static class DirectGrantTempPermissionRequest {
        public String targetUsername;
        public String customerName;
        public Integer durationMinutes;
        public String reason;
    }

    public static class UpdateDurationPresetsRequest {
        public List<Integer> durationPresets = new ArrayList<>();
    }
}
