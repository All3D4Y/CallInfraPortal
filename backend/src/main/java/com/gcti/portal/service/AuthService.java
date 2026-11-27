package com.gcti.portal.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.gcti.portal.config.JwtTokenProvider;
import com.gcti.portal.dto.AuthDtos.ChangePasswordRequest;
import com.gcti.portal.dto.AuthDtos.CreateUserRequest;
import com.gcti.portal.dto.AuthDtos.LoginRequest;
import com.gcti.portal.dto.AuthDtos.LoginResponse;
import com.gcti.portal.dto.AuthDtos.UpdateUserRequest;
import com.gcti.portal.dto.AuthDtos.UserInfoDto;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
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
    private final ObjectMapper mapper = new ObjectMapper();

    public static class UserScope {
        public String username;
        public String role;
        public List<String> assignedCustomers = new ArrayList<>();
        public boolean restrictToAssigned;

        public boolean isUnrestricted() {
            return "ADMIN".equalsIgnoreCase(role) || !restrictToAssigned;
        }

        public boolean canAccessCustomer(String customerName) {
            if (isUnrestricted()) return true;
            if (assignedCustomers == null || assignedCustomers.isEmpty()) return false;
            if (customerName == null || customerName.trim().isEmpty()) return false;
            for (String ac : assignedCustomers) {
                if (ac != null && ac.trim().equalsIgnoreCase(customerName.trim())) return true;
            }
            return false;
        }
    }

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
                "SELECT id, username, password_hash, display_name, role, is_active, assigned_customers::text, restrict_to_assigned, last_login_at, created_at FROM users WHERE username = ?",
                this::mapUserRow,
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
                "SELECT id, username, password_hash, display_name, role, is_active, assigned_customers::text, restrict_to_assigned, last_login_at, created_at FROM users WHERE username = ?",
                this::mapUserRow,
                username);
        if (found.isEmpty()) throw new IllegalArgumentException("사용자를 찾을 수 없습니다.");
        return toDto(found.get(0));
    }

    public UserScope getUserScope(String username) {
        UserScope sc = new UserScope();
        sc.username = username;
        if (isBlank(username) || "anonymousUser".equals(username)) {
            sc.role = "VIEWER";
            return sc;
        }
        List<UserRow> found = jdbc.query(
                "SELECT id, username, '' AS password_hash, display_name, role, is_active, assigned_customers::text, restrict_to_assigned, last_login_at, created_at FROM users WHERE username = ?",
                this::mapUserRow,
                username.trim());
        if (found.isEmpty()) {
            sc.role = "VIEWER";
            return sc;
        }
        UserRow row = found.get(0);
        sc.role = row.role != null ? row.role.trim().toUpperCase(Locale.ROOT) : "VIEWER";
        sc.assignedCustomers = row.assignedCustomers != null ? row.assignedCustomers : new ArrayList<>();
        sc.restrictToAssigned = !"ADMIN".equals(sc.role) && row.restrictToAssigned;
        return sc;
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
                "SELECT id, username, '' AS password_hash, display_name, role, is_active, assigned_customers::text, restrict_to_assigned, last_login_at, created_at FROM users ORDER BY id",
                (rs, rn) -> toDto(mapUserRow(rs, rn)));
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
        String assignedJson = toJsonList(req.assignedCustomers);
        boolean restrict = !"ADMIN".equals(role) && Boolean.TRUE.equals(req.restrictToAssigned);
        jdbc.update(
                "INSERT INTO users (username, password_hash, display_name, role, is_active, assigned_customers, restrict_to_assigned) VALUES (?, ?, ?, ?, TRUE, ?::jsonb, ?)",
                uname, passwordEncoder.encode(req.password), dname, role, assignedJson, restrict);
        auditService.recordSimple("CREATE", "Auth", "User", uname, "", "",
                "계정 생성 role=" + role + (req.assignedCustomers != null && !req.assignedCustomers.isEmpty() ? " 담당센터=" + req.assignedCustomers.size() : ""));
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
            String nextRole = req.role.trim().toUpperCase();
            jdbc.update("UPDATE users SET role = ?, updated_at = NOW() WHERE id = ?", nextRole, id);
            if ("ADMIN".equals(nextRole)) {
                jdbc.update("UPDATE users SET restrict_to_assigned = FALSE WHERE id = ?", id);
            }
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
        if (req.assignedCustomers != null) {
            jdbc.update("UPDATE users SET assigned_customers = ?::jsonb, updated_at = NOW() WHERE id = ?",
                    toJsonList(req.assignedCustomers), id);
        }
        if (req.restrictToAssigned != null) {
            boolean restrict = !"admin".equalsIgnoreCase(uname) && req.restrictToAssigned;
            jdbc.update("UPDATE users SET restrict_to_assigned = ?, updated_at = NOW() WHERE id = ?", restrict, id);
        }
        auditService.recordSimple("UPDATE", "Auth", "User", uname, "", "", "계정 정보 수정");
        return getUserInfo(uname);
    }

    private UserRow mapUserRow(ResultSet rs, int rn) throws SQLException {
        UserRow u = new UserRow();
        u.id = rs.getLong("id");
        u.username = rs.getString("username");
        u.passwordHash = rs.getString("password_hash");
        u.displayName = rs.getString("display_name");
        u.role = rs.getString("role");
        u.isActive = rs.getBoolean("is_active");
        u.assignedCustomers = parseJsonList(rs.getString("assigned_customers"));
        u.restrictToAssigned = rs.getBoolean("restrict_to_assigned");
        u.lastLoginAt = rs.getTimestamp("last_login_at");
        u.createdAt = rs.getTimestamp("created_at");
        return u;
    }

    private List<String> parseJsonList(String raw) {
        if (isBlank(raw)) return new ArrayList<>();
        try {
            List<String> list = mapper.readValue(raw, new TypeReference<List<String>>() {});
            return list != null ? list : new ArrayList<>();
        } catch (Exception ex) {
            return new ArrayList<>();
        }
    }

    private String toJsonList(List<String> list) {
        if (list == null || list.isEmpty()) return "[]";
        try {
            List<String> clean = new ArrayList<>();
            for (String item : list) {
                if (item != null && !item.trim().isEmpty() && !clean.contains(item.trim())) {
                    clean.add(item.trim());
                }
            }
            return mapper.writeValueAsString(clean);
        } catch (Exception ex) {
            return "[]";
        }
    }

    private static UserInfoDto toDto(UserRow u) {
        SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd HH:mm:ss");
        UserInfoDto d = new UserInfoDto();
        d.id = u.id;
        d.username = u.username;
        d.displayName = u.displayName;
        d.role = u.role;
        d.isActive = u.isActive;
        d.assignedCustomers = u.assignedCustomers != null ? new ArrayList<>(u.assignedCustomers) : Collections.emptyList();
        d.restrictToAssigned = u.restrictToAssigned;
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
        List<String> assignedCustomers = new ArrayList<>();
        boolean restrictToAssigned;
        Timestamp lastLoginAt;
        Timestamp createdAt;
    }
}
