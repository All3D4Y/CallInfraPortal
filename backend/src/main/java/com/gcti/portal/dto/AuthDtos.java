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

    public static class LoginResponse {
        public String token;
        public boolean requirePasswordSetup;
        public String setupToken;
        public UserInfoDto user;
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
}
