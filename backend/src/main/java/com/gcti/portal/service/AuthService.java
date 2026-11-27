package com.gcti.portal.service;

import com.gcti.portal.config.JwtTokenProvider;
import com.gcti.portal.dto.AuthDtos.ChangePasswordRequest;
import com.gcti.portal.dto.AuthDtos.CreateUserRequest;
import com.gcti.portal.dto.AuthDtos.LoginRequest;
import com.gcti.portal.dto.AuthDtos.LoginResponse;
import com.gcti.portal.dto.AuthDtos.UpdateUserRequest;
import com.gcti.portal.dto.AuthDtos.UserInfoDto;
import java.sql.Timestamp;
import java.text.SimpleDateFormat;
import java.util.List;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AuthService {

    private final JdbcTemplate jdbc;
    private final PasswordEncoder passwordEncoder;
    private final JwtTokenProvider jwtProvider;
    private final AuditService auditService;

    public AuthService(
            JdbcTemplate jdbc,
            PasswordEncoder passwordEncoder,
            JwtTokenProvider jwtProvider,
            AuditService auditService) {
        this.jdbc = jdbc;
        this.passwordEncoder = passwordEncoder;
        this.jwtProvider = jwtProvider;
        this.auditService = auditService;
    }

    public LoginResponse login(LoginRequest req) {
        if (req == null || isBlank(req.username) || isBlank(req.password)) {
            throw new IllegalArgumentException("아이디와 비밀번호를 입력하세요.");
        }
        String uname = req.username.trim();
        List<UserRow> found = jdbc.query(
                "SELECT id, username, password_hash, display_name, role, is_active, last_login_at, created_at FROM users WHERE username = ?",
                (rs, rn) -> {
                    UserRow u = new UserRow();
                    u.id = rs.getLong("id");
                    u.username = rs.getString("username");
                    u.passwordHash = rs.getString("password_hash");
                    u.displayName = rs.getString("display_name");
                    u.role = rs.getString("role");
                    u.isActive = rs.getBoolean("is_active");
                    u.lastLoginAt = rs.getTimestamp("last_login_at");
                    u.createdAt = rs.getTimestamp("created_at");
                    return u;
                },
                uname);

        if (found.isEmpty()) {
            auditService.recordWithOperator(uname, "LOGIN_FAIL", "Auth", "User", uname, "", "", "존재하지 않는 계정", null);
            throw new IllegalArgumentException("아이디 또는 비밀번호가 올바르지 않습니다.");
        }
        UserRow user = found.get(0);
        if (!user.isActive) {
            auditService.recordWithOperator(uname, "LOGIN_FAIL", "Auth", "User", uname, "", "", "비활성화된 계정", null);
            throw new IllegalStateException("비활성화된 계정입니다. 관리자에게 문의하세요.");
        }
        if (!passwordEncoder.matches(req.password, user.passwordHash)) {
            auditService.recordWithOperator(uname, "LOGIN_FAIL", "Auth", "User", uname, "", "", "비밀번호 불일치", null);
            throw new IllegalArgumentException("아이디 또는 비밀번호가 올바르지 않습니다.");
        }

        jdbc.update("UPDATE users SET last_login_at = NOW(), updated_at = NOW() WHERE id = ?", user.id);
        user.lastLoginAt = new Timestamp(System.currentTimeMillis());

        String token = jwtProvider.generateToken(user.username, user.role, user.displayName);
        auditService.recordWithOperator(user.username, "LOGIN", "Auth", "User", user.username, "", "", "로그인 성공 (" + user.role + ")", null);

        LoginResponse resp = new LoginResponse();
        resp.token = token;
        resp.user = toDto(user);
        return resp;
    }

    public UserInfoDto getUserInfo(String username) {
        List<UserRow> found = jdbc.query(
                "SELECT id, username, password_hash, display_name, role, is_active, last_login_at, created_at FROM users WHERE username = ?",
                (rs, rn) -> {
                    UserRow u = new UserRow();
                    u.id = rs.getLong("id");
                    u.username = rs.getString("username");
                    u.displayName = rs.getString("display_name");
                    u.role = rs.getString("role");
                    u.isActive = rs.getBoolean("is_active");
                    u.lastLoginAt = rs.getTimestamp("last_login_at");
                    u.createdAt = rs.getTimestamp("created_at");
                    return u;
                },
                username);
        if (found.isEmpty()) throw new IllegalArgumentException("사용자를 찾을 수 없습니다.");
        return toDto(found.get(0));
    }

    @Transactional
    public void changePassword(String username, ChangePasswordRequest req) {
        if (req == null || isBlank(req.currentPassword) || isBlank(req.newPassword)) {
            throw new IllegalArgumentException("현재 비밀번호와 새 비밀번호를 입력하세요.");
        }
        if (req.newPassword.length() < 6) {
            throw new IllegalArgumentException("새 비밀번호는 6자 이상이어야 합니다.");
        }
        String hash = jdbc.queryForObject("SELECT password_hash FROM users WHERE username = ?", String.class, username);
        if (hash == null || !passwordEncoder.matches(req.currentPassword, hash)) {
            throw new IllegalArgumentException("현재 비밀번호가 일치하지 않습니다.");
        }
        jdbc.update("UPDATE users SET password_hash = ?, updated_at = NOW() WHERE username = ?",
                passwordEncoder.encode(req.newPassword), username);
        auditService.recordSimple("UPDATE", "Auth", "User", username, "", "", "비밀번호 변경");
    }

    public List<UserInfoDto> listUsers() {
        return jdbc.query(
                "SELECT id, username, display_name, role, is_active, last_login_at, created_at FROM users ORDER BY id",
                (rs, rn) -> {
                    UserRow u = new UserRow();
                    u.id = rs.getLong("id");
                    u.username = rs.getString("username");
                    u.displayName = rs.getString("display_name");
                    u.role = rs.getString("role");
                    u.isActive = rs.getBoolean("is_active");
                    u.lastLoginAt = rs.getTimestamp("last_login_at");
                    u.createdAt = rs.getTimestamp("created_at");
                    return toDto(u);
                });
    }

    @Transactional
    public UserInfoDto createUser(CreateUserRequest req) {
        if (req == null || isBlank(req.username) || isBlank(req.password)) {
            throw new IllegalArgumentException("아이디와 비밀번호를 입력하세요.");
        }
        String uname = req.username.trim();
        Integer cnt = jdbc.queryForObject("SELECT COUNT(*) FROM users WHERE LOWER(username) = LOWER(?)", Integer.class, uname);
        if (cnt != null && cnt > 0) {
            throw new IllegalStateException("이미 존재하는 사용자 ID입니다: " + uname);
        }
        String role = isBlank(req.role) ? "OPERATOR" : req.role.trim().toUpperCase();
        String dname = isBlank(req.displayName) ? uname : req.displayName.trim();
        jdbc.update("INSERT INTO users (username, password_hash, display_name, role, is_active) VALUES (?, ?, ?, ?, TRUE)",
                uname, passwordEncoder.encode(req.password), dname, role);
        auditService.recordSimple("CREATE", "Auth", "User", uname, "", "", "계정 생성 role=" + role);
        return getUserInfo(uname);
    }

    @Transactional
    public UserInfoDto updateUser(long id, UpdateUserRequest req) {
        List<String> names = jdbc.query("SELECT username FROM users WHERE id = ?", (rs, rn) -> rs.getString("username"), id);
        if (names.isEmpty()) throw new IllegalArgumentException("사용자를 찾을 수 없습니다.");
        String uname = names.get(0);

        if (req.displayName != null && !req.displayName.trim().isEmpty()) {
            jdbc.update("UPDATE users SET display_name = ?, updated_at = NOW() WHERE id = ?", req.displayName.trim(), id);
        }
        if (req.role != null && !req.role.trim().isEmpty()) {
            jdbc.update("UPDATE users SET role = ?, updated_at = NOW() WHERE id = ?", req.role.trim().toUpperCase(), id);
        }
        if (req.isActive != null) {
            if ("admin".equalsIgnoreCase(uname) && !req.isActive) {
                throw new IllegalArgumentException("기본 admin 계정은 비활성화할 수 없습니다.");
            }
            jdbc.update("UPDATE users SET is_active = ?, updated_at = NOW() WHERE id = ?", req.isActive, id);
        }
        if (req.resetPassword != null && !req.resetPassword.trim().isEmpty()) {
            jdbc.update("UPDATE users SET password_hash = ?, updated_at = NOW() WHERE id = ?",
                    passwordEncoder.encode(req.resetPassword.trim()), id);
        }
        auditService.recordSimple("UPDATE", "Auth", "User", uname, "", "", "계정 정보 수정");
        return getUserInfo(uname);
    }

    private static UserInfoDto toDto(UserRow u) {
        SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd HH:mm:ss");
        UserInfoDto d = new UserInfoDto();
        d.id = u.id;
        d.username = u.username;
        d.displayName = u.displayName;
        d.role = u.role;
        d.isActive = u.isActive;
        d.lastLoginAt = u.lastLoginAt != null ? sdf.format(u.lastLoginAt) : "";
        d.createdAt = u.createdAt != null ? sdf.format(u.createdAt) : "";
        return d;
    }

    private static boolean isBlank(String s) { return s == null || s.trim().isEmpty(); }

    private static class UserRow {
        long id;
        String username;
        String passwordHash;
        String displayName;
        String role;
        boolean isActive;
        Timestamp lastLoginAt;
        Timestamp createdAt;
    }
}
