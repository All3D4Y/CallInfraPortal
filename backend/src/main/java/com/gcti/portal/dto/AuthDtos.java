package com.gcti.portal.dto;

public class AuthDtos {
    public static class LoginRequest {
        public String username;
        public String password;
    }

    public static class UserInfoDto {
        public Long id;
        public String username;
        public String displayName;
        public String role;
        public boolean isActive;
        public String lastLoginAt;
        public String createdAt;
    }

    public static class LoginResponse {
        public String token;
        public UserInfoDto user;
    }

    public static class ChangePasswordRequest {
        public String currentPassword;
        public String newPassword;
    }

    public static class CreateUserRequest {
        public String username;
        public String password;
        public String displayName;
        public String role = "OPERATOR";
    }

    public static class UpdateUserRequest {
        public String displayName;
        public String role;
        public Boolean isActive;
        public String resetPassword;
    }
}
