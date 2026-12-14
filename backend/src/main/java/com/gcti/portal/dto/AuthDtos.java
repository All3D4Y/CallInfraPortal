package com.gcti.portal.dto;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

public class AuthDtos {
    public static class LoginRequest {
        public String username;
        public String password;
    }

    public static class CheckUsernameRequest {
        public String username;
    }

    public static class CheckUsernameResponse {
        public String username;
        public String displayName;
        public String role;
        public boolean requirePasswordSetup;
        public String setupToken;
    }

    public static class UserInfoDto {
        public Long id;
        public String username;
        public String displayName;
        public String role;
        public String affiliationMajorId = "";
        public String affiliationMajorName = "";
        public String affiliationSubId = "";
        public String affiliationSubName = "";
        public boolean centerScoped;
        public boolean isActive;
        public List<String> assignedCustomers = new ArrayList<>();
        public boolean restrictToAssigned;
        public boolean allowAgentGroup;
        public boolean allowApInfo;
        public boolean allowUnusedRead;
        public Map<String, Boolean> permissionOverrides = new LinkedHashMap<>();
        public boolean mustChangePassword;
        public int failedLoginAttempts;
        public String deletedAt;
        public String deleteScheduledAt;
        public String deletedBy;
        public long remainingDeleteSeconds;
        public String lastLoginAt;
        public String createdAt;
    }

    public static class SessionPolicyDto {
        public boolean autoLogoutEnabled = true;
        public int idleTimeoutMinutes = 60;
        public int warningSeconds = 60;
        public boolean ccpExempt = true;
        public String updatedBy = "";
        public String updatedAt = "";
    }

    public static class SessionPolicyUpdateRequest {
        public Boolean autoLogoutEnabled;
        public Integer idleTimeoutMinutes;
        public Integer warningSeconds;
    }

    public static class SessionKeepaliveResponse {
        public String token;
        public long tokenExpiresAt;
        public SessionPolicyDto policy;
    }

    public static class LogoutRequest {
        public String reason;
        public Integer idleMinutes;
    }

    public static class IpAllowlistEntryDto {
        public String cidr = "";
        public String rawSource = "";
        public String memo = "";
        public boolean containsClientIp;
        public boolean protectedRule;
        public String protectedReason = "";
        public String createdBy = "";
        public String createdAt = "";
    }

    public static class IpAllowlistResponse {
        public int port = 9443;
        public String zone = "public";
        public String clientIp = "";
        public boolean canManage;
        public boolean firewalldActive;
        public String error = "";
        public List<IpAllowlistEntryDto> entries = new ArrayList<>();
    }

    public static class IpAllowlistAddRequest {
        public String cidr;
        public String memo;
    }

    public static class IpAllowlistMemoRequest {
        public String cidr;
        public String memo;
    }

    public static class IpAllowlistRemoveRequest {
        public String cidr;
    }

    public static class LoginResponse {
        public String token;
        public Long tokenExpiresAt;
        public boolean requirePasswordSetup;
        public String setupToken;
        public UserInfoDto user;
        public SessionPolicyDto sessionPolicy;
    }

    public static class ChangePasswordRequest {
        public String currentPassword;
        public String newPassword;
    }

    public static class CompleteInitialPasswordRequest {
        public String newPassword;
    }

    public static class CreateUserRequest {
        public String username;
        public String password;
        public String displayName;
        public String role = "OPERATOR";
        public String affiliationMajorId;
        public String affiliationSubId;
        public List<String> assignedCustomers;
        public Boolean restrictToAssigned;
        public Boolean allowAgentGroup;
        public Boolean allowApInfo;
        public Boolean allowUnusedRead;
        public Map<String, Boolean> permissionOverrides;
    }

    public static class UpdateUserRequest {
        public String username;
        public String displayName;
        public String role;
        public String affiliationMajorId;
        public String affiliationSubId;
        public Boolean isActive;
        public String resetPassword;
        public Boolean resetToInitial;
        public List<String> assignedCustomers;
        public Boolean restrictToAssigned;
        public Boolean allowAgentGroup;
        public Boolean allowApInfo;
        public Boolean allowUnusedRead;
        public Map<String, Boolean> permissionOverrides;
    }

    public static class ActiveSessionDto {
        public String username = "";
        public String displayName = "";
        public String role = "";
        public List<String> assignedCenters = new ArrayList<>();
        public String status = "ACTIVE";          // CCP | ACTIVE | IDLE
        public String mode = "PORTAL";            // CCP_PIP | CCP_WIDGET | CCP_TAB | PORTAL_ACTIVE | PORTAL
        public String modeLabel = "포탈";
        public List<String> activeModes = new ArrayList<>();
        public String currentTarget = "";
        public String clientIp = "";
        public String clientEnv = "";
        public String loginAt = "";
        public String lastActiveAt = "";
        public long lastSeenSecondsAgo;
        public long idleSeconds;
        public long sessionDurationMinutes;
        public Boolean streamOk;
        public boolean currentUser;
    }

    public static class ActiveSessionsResponse {
        public int totalCount;
        public int ccpCount;
        public int activeCount;
        public int idleCount;
        public String generatedAt = "";
        public List<ActiveSessionDto> sessions = new ArrayList<>();
    }

    public static class ForceLogoutResponse {
        public boolean ok;
        public String username = "";
        public String message = "";
    }
}
