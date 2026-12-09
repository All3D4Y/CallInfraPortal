package com.gcti.portal.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.gcti.portal.config.JwtTokenProvider;
import com.gcti.portal.dto.AuthDtos.ChangePasswordRequest;
import com.gcti.portal.dto.AuthDtos.CheckUsernameResponse;
import com.gcti.portal.dto.AuthDtos.CompleteInitialPasswordRequest;
import com.gcti.portal.dto.AuthDtos.CreateUserRequest;
import com.gcti.portal.dto.AuthDtos.LoginRequest;
import com.gcti.portal.dto.AuthDtos.LoginResponse;
import com.gcti.portal.dto.AuthDtos.SessionKeepaliveResponse;
import com.gcti.portal.dto.AuthDtos.SessionPolicyDto;
import com.gcti.portal.dto.AuthDtos.UpdateUserRequest;
import com.gcti.portal.dto.AuthDtos.UserInfoDto;
import com.gcti.portal.service.RbacAndPrefsService.ResolvedAffiliation;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AuthService {

    private static final String INITIAL_PASSWORD_MARKER = "__INITIAL_PASSWORD_PENDING__";
    private static final String USER_SELECT_COLS =
            "SELECT id, username, %s AS password_hash, display_name, role, affiliation_major_id, affiliation_sub_id, "
            + "is_active, assigned_customers::text, restrict_to_assigned, allow_agent_group, allow_ap_info, allow_unused_read, permission_overrides::text, "
            + "must_change_password, failed_login_attempts, deleted_at, delete_scheduled_at, deleted_by, "
            + "CASE WHEN deleted_at IS NOT NULL AND delete_scheduled_at IS NOT NULL "
            + "THEN GREATEST(0, EXTRACT(EPOCH FROM (delete_scheduled_at - NOW()))::BIGINT) ELSE 0 END AS remaining_delete_seconds, "
            + "last_login_at, created_at FROM users ";

    private final JdbcTemplate jdbc;
    private final PasswordEncoder passwordEncoder;
    private final JwtTokenProvider jwtProvider;
    private final AuditService auditService;
    private final RbacAndPrefsService rbacService;
    private final SessionSecurityService sessionSecurityService;
    private final ObjectMapper mapper = new ObjectMapper();

    public static class UserScope {
        public String username;
        public String role;
        public List<String> assignedCustomers = new ArrayList<>();
        public boolean restrictToAssigned;
        public boolean allowAgentGroup;
        public boolean allowApInfo;
        public boolean allowUnusedRead;

        public boolean isStaff() {
            return "STAFF".equalsIgnoreCase(role);
        }

        public boolean isUnrestricted() {
            return "ADMIN".equalsIgnoreCase(role) || (!restrictToAssigned && !isStaff());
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
            AuditService auditService,
            RbacAndPrefsService rbacService,
            SessionSecurityService sessionSecurityService) {
        this.jdbc = jdbc;
        this.passwordEncoder = passwordEncoder;
        this.jwtProvider = jwtProvider;
        this.auditService = auditService;
        this.rbacService = rbacService;
        this.sessionSecurityService = sessionSecurityService;
    }

    @Scheduled(fixedDelay = 300_000)
    @Transactional
    public void purgeExpiredDeletedUsers() {
        List<UserRow> expired = jdbc.query(
                String.format(USER_SELECT_COLS, "''")
                + "WHERE deleted_at IS NOT NULL AND delete_scheduled_at IS NOT NULL AND delete_scheduled_at <= NOW()",
                this::mapUserRow);
        for (UserRow u : expired) {
            if ("admin".equalsIgnoreCase(u.username)) continue;
            permanentlyEraseRow(u, "system", "24시간 유예기간 만료로 계정 영구 삭제");
        }
    }

    public CheckUsernameResponse checkUsername(String username) {
        purgeExpiredDeletedUsers();
        if (isBlank(username)) {
            throw new IllegalArgumentException("아이디를 입력하세요.");
        }
        String uname = username.trim();
        List<UserRow> found = jdbc.query(
                String.format(USER_SELECT_COLS, "password_hash") + "WHERE username = ?",
                this::mapUserRow,
                uname);
        if (found.isEmpty()) {
            throw new IllegalArgumentException("존재하지 않는 계정입니다.");
        }
        UserRow user = found.get(0);
        if (user.deletedAt != null) {
            throw new IllegalStateException("삭제 대기 중인 계정입니다. 관리자에게 복구를 요청하세요.");
        }
        if (!user.isActive) {
            if (user.failedLoginAttempts >= 5) {
                throw new IllegalStateException("비밀번호 5회 이상 오류로 비활성화된 계정입니다. 관리자에게 활성화 및 비밀번호 초기화를 요청하세요.");
            }
            throw new IllegalStateException("비활성화된 계정입니다. 관리자에게 활성화 및 비밀번호 초기화를 요청하세요.");
        }
        CheckUsernameResponse resp = new CheckUsernameResponse();
        resp.username = user.username;
        resp.displayName = user.displayName;
        resp.role = user.role;
        if (INITIAL_PASSWORD_MARKER.equals(user.passwordHash)) {
            resp.requirePasswordSetup = true;
            resp.setupToken = jwtProvider.generatePasswordSetupToken(user.username, user.role, user.displayName);
        }
        return resp;
    }

    public LoginResponse login(LoginRequest req) {
        purgeExpiredDeletedUsers();
        if (req == null || isBlank(req.username)) {
            throw new IllegalArgumentException("아이디를 입력하세요.");
        }
        String uname = req.username.trim();
        List<UserRow> found = jdbc.query(
                String.format(USER_SELECT_COLS, "password_hash") + "WHERE username = ?",
                this::mapUserRow,
                uname);

        if (found.isEmpty()) {
            auditService.recordWithOperator(uname, "LOGIN_FAIL", "Auth", "User", uname, "", "", "존재하지 않는 계정", null);
            throw new IllegalArgumentException("아이디 또는 비밀번호가 올바르지 않습니다.");
        }
        UserRow user = found.get(0);
        if (user.deletedAt != null) {
            auditService.recordWithOperator(uname, "LOGIN_FAIL", "Auth", "User", uname, "", "", "삭제 대기 중인 계정", null);
            throw new IllegalStateException("삭제 대기 중인 계정입니다. 관리자에게 복구를 요청하세요.");
        }
        if (!user.isActive) {
            auditService.recordWithOperator(uname, "LOGIN_FAIL", "Auth", "User", uname, "", "", "비활성화된 계정", null);
            if (user.failedLoginAttempts >= 5) {
                throw new IllegalStateException("비밀번호 5회 이상 오류로 비활성화된 계정입니다. 관리자에게 활성화 및 비밀번호 초기화를 요청하세요.");
            }
            throw new IllegalStateException("비활성화된 계정입니다. 관리자에게 활성화 및 비밀번호 초기화를 요청하세요.");
        }

        if (INITIAL_PASSWORD_MARKER.equals(user.passwordHash)) {
            LoginResponse resp = new LoginResponse();
            resp.requirePasswordSetup = true;
            resp.setupToken = jwtProvider.generatePasswordSetupToken(user.username, user.role, user.displayName);
            resp.user = toDto(user);
            return resp;
        }

        if (isBlank(req.password)) {
            throw new IllegalArgumentException("비밀번호를 입력하세요.");
        }
        if (!passwordEncoder.matches(req.password, user.passwordHash)) {
            int nextFails = user.failedLoginAttempts + 1;
            boolean isSuperAdmin = "admin".equalsIgnoreCase(user.username);
            if (!isSuperAdmin && nextFails >= 5) {
                jdbc.update("UPDATE users SET failed_login_attempts = ?, is_active = FALSE, updated_at = NOW() WHERE id = ?",
                        nextFails, user.id);
                auditService.recordWithOperator(uname, "LOGIN_FAIL", "Auth", "User", uname, "", "",
                        "비밀번호 오류 " + nextFails + "회로 계정 자동 비활성화", null);
                throw new IllegalStateException("비밀번호 오류 " + nextFails + "회로 계정이 비활성화되었습니다. 관리자에게 활성화 및 비밀번호 초기화를 요청하세요.");
            }
            jdbc.update("UPDATE users SET failed_login_attempts = ?, updated_at = NOW() WHERE id = ?",
                    nextFails, user.id);
            auditService.recordWithOperator(uname, "LOGIN_FAIL", "Auth", "User", uname, "", "",
                    "비밀번호 오류 " + nextFails + "회", null);
            throw new IllegalArgumentException(!isSuperAdmin
                    ? ("비밀번호 오류 " + nextFails + "회 (5회 오류 시 계정 비활성화)")
                    : ("비밀번호 오류 " + nextFails + "회"));
        }

        if (user.mustChangePassword) {
            jdbc.update("UPDATE users SET failed_login_attempts = 0, updated_at = NOW() WHERE id = ?", user.id);
            user.failedLoginAttempts = 0;
            LoginResponse resp = new LoginResponse();
            resp.requirePasswordSetup = true;
            resp.setupToken = jwtProvider.generatePasswordSetupToken(user.username, user.role, user.displayName);
            resp.user = toDto(user);
            return resp;
        }

        jdbc.update("UPDATE users SET failed_login_attempts = 0, last_login_at = NOW(), updated_at = NOW() WHERE id = ?", user.id);
        user.failedLoginAttempts = 0;
        user.lastLoginAt = new Timestamp(System.currentTimeMillis());

        long ttlMs = sessionSecurityService.effectiveAccessTokenTtlMs();
        long expiresAt = System.currentTimeMillis() + ttlMs;
        String token = jwtProvider.generateToken(user.username, user.role, user.displayName, ttlMs);
        auditService.recordWithOperator(user.username, "LOGIN", "Auth", "User", user.username, "", "", "로그인 성공 (" + user.role + ")", null);

        LoginResponse resp = new LoginResponse();
        resp.token = token;
        resp.tokenExpiresAt = expiresAt;
        resp.user = toDto(user);
        resp.sessionPolicy = sessionSecurityService.getPolicy();
        return resp;
    }

    @Transactional
    public LoginResponse completeInitialPassword(String username, CompleteInitialPasswordRequest req) {
        if (isBlank(username) || "anonymousUser".equals(username)) {
            throw new IllegalArgumentException("인증 정보가 유효하지 않습니다.");
        }
        if (req == null || isBlank(req.newPassword) || req.newPassword.trim().length() < 6) {
            throw new IllegalArgumentException("새 비밀번호는 6자 이상이어야 합니다.");
        }
        String uname = username.trim();
        List<UserRow> found = jdbc.query(
                String.format(USER_SELECT_COLS, "password_hash") + "WHERE username = ?",
                this::mapUserRow,
                uname);
        if (found.isEmpty()) {
            throw new IllegalArgumentException("사용자를 찾을 수 없습니다.");
        }
        UserRow user = found.get(0);
        if (!user.isActive) {
            if (user.failedLoginAttempts >= 5) {
                throw new IllegalStateException("비밀번호 5회 이상 오류로 비활성화된 계정입니다. 관리자에게 활성화 및 비밀번호 초기화를 요청하세요.");
            }
            throw new IllegalStateException("비활성화된 계정입니다. 관리자에게 활성화 및 비밀번호 초기화를 요청하세요.");
        }
        if (!user.mustChangePassword && !INITIAL_PASSWORD_MARKER.equals(user.passwordHash)) {
            throw new IllegalStateException("이미 초기 비밀번호 설정이 완료된 계정입니다. 일반 로그인을 이용해 주세요.");
        }

        String nextHash = passwordEncoder.encode(req.newPassword.trim());
        jdbc.update(
                "UPDATE users SET password_hash = ?, must_change_password = FALSE, failed_login_attempts = 0, last_login_at = NOW(), updated_at = NOW() WHERE id = ?",
                nextHash, user.id);
        user.mustChangePassword = false;
        user.failedLoginAttempts = 0;
        user.lastLoginAt = new Timestamp(System.currentTimeMillis());

        auditService.recordWithOperator(user.username, "UPDATE", "Auth", "User", user.username, "", "", "최초 로그인 비밀번호 설정 완료", null);
        auditService.recordWithOperator(user.username, "LOGIN", "Auth", "User", user.username, "", "", "로그인 성공 (" + user.role + ")", null);

        long ttlMs = sessionSecurityService.effectiveAccessTokenTtlMs();
        long expiresAt = System.currentTimeMillis() + ttlMs;
        LoginResponse resp = new LoginResponse();
        resp.token = jwtProvider.generateToken(user.username, user.role, user.displayName, ttlMs);
        resp.tokenExpiresAt = expiresAt;
        resp.user = toDto(user);
        resp.sessionPolicy = sessionSecurityService.getPolicy();
        return resp;
    }

    public SessionKeepaliveResponse keepalive(String username) {
        if (isBlank(username) || "anonymousUser".equals(username)) {
            throw new IllegalArgumentException("인증 정보가 유효하지 않습니다.");
        }
        List<UserRow> found = jdbc.query(
                String.format(USER_SELECT_COLS, "''") + "WHERE username = ?",
                this::mapUserRow,
                username.trim());
        if (found.isEmpty()) {
            throw new IllegalArgumentException("사용자를 찾을 수 없습니다.");
        }
        UserRow user = found.get(0);
        if (!user.isActive || user.deletedAt != null) {
            throw new IllegalStateException("비활성화되었거나 삭제 대기 중인 계정입니다.");
        }
        SessionPolicyDto policy = sessionSecurityService.getPolicy();
        long ttlMs = sessionSecurityService.effectiveAccessTokenTtlMs();
        long expiresAt = System.currentTimeMillis() + ttlMs;

        SessionKeepaliveResponse resp = new SessionKeepaliveResponse();
        resp.token = jwtProvider.generateToken(user.username, user.role, user.displayName, ttlMs);
        resp.tokenExpiresAt = expiresAt;
        resp.policy = policy;
        return resp;
    }

    public UserInfoDto getUserInfo(String username) {
        List<UserRow> found = jdbc.query(
                String.format(USER_SELECT_COLS, "''") + "WHERE username = ?",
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
                String.format(USER_SELECT_COLS, "''") + "WHERE username = ?",
                this::mapUserRow,
                username.trim());
        if (found.isEmpty()) {
            sc.role = "VIEWER";
            return sc;
        }
        UserRow row = found.get(0);
        if (!row.isActive || row.deletedAt != null) {
            sc.role = "VIEWER";
            sc.assignedCustomers = Collections.emptyList();
            sc.restrictToAssigned = true;
            sc.allowAgentGroup = false;
            sc.allowApInfo = false;
            sc.allowUnusedRead = false;
            return sc;
        }
        ResolvedAffiliation aff = rbacService.resolveAffiliationForUser(
                row.username, row.role, row.affiliationMajorId, row.affiliationSubId);
        if (aff.superAdmin) {
            sc.role = "ADMIN";
            sc.assignedCustomers = row.assignedCustomers != null ? row.assignedCustomers : new ArrayList<>();
            sc.allowAgentGroup = true;
            sc.allowApInfo = true;
            sc.allowUnusedRead = true;
            sc.restrictToAssigned = false;
            return sc;
        }
        boolean centerScoped = aff.sub != null && aff.sub.centerScoped;
        sc.role = RbacAndPrefsService.deriveCompatRole(aff.sub);
        sc.assignedCustomers = row.assignedCustomers != null ? row.assignedCustomers : new ArrayList<>();
        sc.allowAgentGroup = row.allowAgentGroup;
        sc.allowApInfo = row.allowApInfo;
        sc.allowUnusedRead = row.allowUnusedRead;
        sc.restrictToAssigned = centerScoped;
        return sc;
    }

    @Transactional
    public void changePassword(String username, ChangePasswordRequest req) {
        if (req == null || isBlank(req.currentPassword) || isBlank(req.newPassword)) {
            throw new IllegalArgumentException("현재 비밀번호와 새 비밀번호를 입력하세요.");
        }
        if (req.newPassword.trim().length() < 6) {
            throw new IllegalArgumentException("새 비밀번호는 6자 이상이어야 합니다.");
        }
        String hash = jdbc.queryForObject("SELECT password_hash FROM users WHERE username = ?", String.class, username);
        if (hash == null || INITIAL_PASSWORD_MARKER.equals(hash) || !passwordEncoder.matches(req.currentPassword, hash)) {
            throw new IllegalArgumentException("현재 비밀번호가 일치하지 않습니다.");
        }
        jdbc.update("UPDATE users SET password_hash = ?, must_change_password = FALSE, updated_at = NOW() WHERE username = ?",
                passwordEncoder.encode(req.newPassword.trim()), username);
        auditService.recordSimple("UPDATE", "Auth", "User", username, "", "", "비밀번호 변경");
    }

    public List<UserInfoDto> listUsers() {
        purgeExpiredDeletedUsers();
        return jdbc.query(
                String.format(USER_SELECT_COLS, "''") + "ORDER BY CASE WHEN deleted_at IS NULL THEN 0 ELSE 1 END, id",
                (rs, rn) -> toDto(mapUserRow(rs, rn)));
    }

    @Transactional
    public UserInfoDto createUser(CreateUserRequest req) {
        purgeExpiredDeletedUsers();
        if (req == null || isBlank(req.username)) {
            throw new IllegalArgumentException("아이디를 입력하세요.");
        }
        String uname = req.username.trim();
        String dname = !isBlank(req.displayName) ? req.displayName.trim() : uname;
        Integer cnt = jdbc.queryForObject("SELECT COUNT(*) FROM users WHERE LOWER(username) = LOWER(?)", Integer.class, uname);
        if (cnt != null && cnt > 0) {
            throw new IllegalStateException("이미 존재하는 사용자 ID입니다: " + uname);
        }
        if ("ADMIN".equalsIgnoreCase(req.role) && isBlank(req.affiliationSubId)) {
            throw new IllegalArgumentException("슈퍼계정(admin)은 추가 생성할 수 없습니다. 소속을 선택해 주세요.");
        }
        ResolvedAffiliation aff;
        if (!isBlank(req.affiliationSubId)) {
            aff = rbacService.resolveSubById(req.affiliationSubId);
            if (aff == null || aff.sub == null) {
                throw new IllegalArgumentException("선택한 소속을 찾을 수 없습니다.");
            }
        } else {
            String fallbackSub = "STAFF".equalsIgnoreCase(req.role)
                    ? "manager"
                    : "VIEWER".equalsIgnoreCase(req.role)
                            ? "etc_default"
                            : "ds_support";
            aff = rbacService.resolveAffiliationForUser(uname, isBlank(req.role) ? "OPERATOR" : req.role, "", fallbackSub);
        }

        boolean centerScoped = aff.sub != null && aff.sub.centerScoped;
        String role = RbacAndPrefsService.deriveCompatRole(aff.sub);
        String assignedJson = centerScoped ? toJsonList(req.assignedCustomers) : "[]";
        Map<String, Boolean> overrides = sanitizeOverrides(req.permissionOverrides, uname, role, centerScoped);
        boolean allowAg = centerScoped && (overrides.containsKey("agentgroup.manage")
                ? Boolean.TRUE.equals(overrides.get("agentgroup.manage"))
                : Boolean.TRUE.equals(req.allowAgentGroup));
        boolean allowAp = centerScoped && (overrides.containsKey("ap.read")
                ? Boolean.TRUE.equals(overrides.get("ap.read"))
                : Boolean.TRUE.equals(req.allowApInfo));
        boolean allowUnused = centerScoped && (overrides.containsKey("unused.read")
                ? Boolean.TRUE.equals(overrides.get("unused.read"))
                : Boolean.TRUE.equals(req.allowUnusedRead));

        String hash = isBlank(req.password)
                ? INITIAL_PASSWORD_MARKER
                : passwordEncoder.encode(req.password.trim());

        jdbc.update(
                "INSERT INTO users (username, password_hash, display_name, role, affiliation_major_id, affiliation_sub_id, is_active, assigned_customers, restrict_to_assigned, allow_agent_group, allow_ap_info, allow_unused_read, permission_overrides, must_change_password) "
                + "VALUES (?, ?, ?, ?, ?, ?, TRUE, ?::jsonb, ?, ?, ?, ?, ?::jsonb, TRUE)",
                uname, hash, dname, role, aff.majorId, aff.sub != null ? aff.sub.id : "", assignedJson, centerScoped, allowAg, allowAp, allowUnused, toJsonOverrides(overrides));
        auditService.recordSimple("CREATE", "Auth", "User", uname, "", "",
                "계정 생성 소속=" + aff.majorName + "/" + (aff.sub != null ? aff.sub.name : "")
                        + (centerScoped && req.assignedCustomers != null && !req.assignedCustomers.isEmpty() ? " 담당센터=" + req.assignedCustomers.size() : "")
                        + (centerScoped ? " AgentGroup배정=" + (allowAg ? "ON" : "OFF") + " AP정보=" + (allowAp ? "ON" : "OFF") + " 미사용조회=" + (allowUnused ? "ON" : "OFF") : "")
                        + (!overrides.isEmpty() ? " 개별권한=" + overrides.size() + "건" : ""));
        return getUserInfo(uname);
    }

    @Transactional
    public UserInfoDto updateUser(long id, UpdateUserRequest req) {
        List<UserRow> rows = jdbc.query(
                String.format(USER_SELECT_COLS, "''") + "WHERE id = ?",
                this::mapUserRow, id);
        if (rows.isEmpty()) throw new IllegalArgumentException("사용자를 찾을 수 없습니다.");
        UserRow existing = rows.get(0);
        if (existing.deletedAt != null) {
            throw new IllegalStateException("삭제 대기 중인 계정은 먼저 복구한 뒤 수정하세요.");
        }
        String uname = existing.username;
        String effectiveRole = existing.role != null ? existing.role.trim().toUpperCase(Locale.ROOT) : "VIEWER";
        ResolvedAffiliation effectiveAff = rbacService.resolveAffiliationForUser(
                uname, effectiveRole, existing.affiliationMajorId, existing.affiliationSubId);

        if (req.username != null && !req.username.trim().isEmpty()) {
            String nextUname = req.username.trim();
            if (!nextUname.equals(uname)) {
                if ("admin".equalsIgnoreCase(uname)) {
                    throw new IllegalArgumentException("기본 admin 계정의 아이디는 변경할 수 없습니다.");
                }
                String actor = auditService.currentUsername();
                if (actor != null && actor.trim().equalsIgnoreCase(uname)) {
                    throw new IllegalArgumentException("현재 로그인 중인 본인 계정의 아이디는 변경할 수 없습니다.");
                }
                Integer dup = jdbc.queryForObject(
                        "SELECT COUNT(*) FROM users WHERE LOWER(username) = LOWER(?) AND id <> ?",
                        Integer.class, nextUname, id);
                if (dup != null && dup > 0) {
                    throw new IllegalStateException("이미 존재하는 사용자 ID입니다: " + nextUname);
                }
                jdbc.update("UPDATE users SET username = ?, updated_at = NOW() WHERE id = ?", nextUname, id);
                jdbc.update("UPDATE user_preferences SET username = ? WHERE LOWER(username) = LOWER(?)", nextUname, uname);
                jdbc.update("UPDATE person_edit_requests SET requester_user = ? WHERE LOWER(requester_user) = LOWER(?)", nextUname, uname);
                uname = nextUname;
            }
        }
        if (req.displayName != null) {
            String dname = req.displayName.trim();
            if (dname.isEmpty()) {
                throw new IllegalArgumentException("이름을 입력하세요.");
            }
            jdbc.update("UPDATE users SET display_name = ?, updated_at = NOW() WHERE id = ?", dname, id);
        }

        if (!isBlank(req.affiliationSubId)) {
            if ("admin".equalsIgnoreCase(uname)) {
                throw new IllegalArgumentException("기본 admin 계정은 슈퍼계정으로 유지됩니다.");
            }
            ResolvedAffiliation nextAff = rbacService.resolveSubById(req.affiliationSubId);
            if (nextAff == null || nextAff.sub == null) {
                throw new IllegalArgumentException("선택한 소속을 찾을 수 없습니다.");
            }
            effectiveAff = nextAff;
            effectiveRole = RbacAndPrefsService.deriveCompatRole(nextAff.sub);
            jdbc.update(
                    "UPDATE users SET affiliation_major_id = ?, affiliation_sub_id = ?, role = ?, restrict_to_assigned = ?, updated_at = NOW() WHERE id = ?",
                    nextAff.majorId, nextAff.sub.id, effectiveRole, nextAff.sub.centerScoped, id);
            if (!nextAff.sub.centerScoped) {
                jdbc.update(
                        "UPDATE users SET assigned_customers = '[]'::jsonb, allow_agent_group = FALSE, allow_ap_info = FALSE, allow_unused_read = FALSE WHERE id = ?",
                        id);
            }
            if (nextAff.sub.centerScoped && existing.permissionOverrides.containsKey("person.temp_grant")) {
                Map<String, Boolean> cleaned = sanitizeOverrides(existing.permissionOverrides, uname, effectiveRole, true);
                jdbc.update("UPDATE users SET permission_overrides = ?::jsonb, updated_at = NOW() WHERE id = ?",
                        toJsonOverrides(cleaned), id);
                existing.permissionOverrides = cleaned;
            }
        } else if (req.role != null && !req.role.trim().isEmpty()) {
            String nextRole = normalizeRole(req.role);
            if ("admin".equalsIgnoreCase(uname) && !"ADMIN".equals(nextRole)) {
                throw new IllegalArgumentException("기본 admin 계정의 권한은 변경할 수 없습니다.");
            }
            if (!"admin".equalsIgnoreCase(uname) && "ADMIN".equals(nextRole)) {
                throw new IllegalArgumentException("슈퍼계정(admin)은 추가 지정할 수 없습니다. 소속을 선택하세요.");
            }
            effectiveRole = nextRole;
            jdbc.update("UPDATE users SET role = ?, updated_at = NOW() WHERE id = ?", nextRole, id);
        }

        if (req.isActive != null) {
            if ("admin".equalsIgnoreCase(uname) && !req.isActive) {
                throw new IllegalArgumentException("기본 admin 계정은 비활성화할 수 없습니다.");
            }
            if (Boolean.TRUE.equals(req.isActive)) {
                jdbc.update("UPDATE users SET is_active = TRUE, failed_login_attempts = 0, updated_at = NOW() WHERE id = ?", id);
            } else {
                jdbc.update("UPDATE users SET is_active = FALSE, updated_at = NOW() WHERE id = ?", id);
            }
        }
        if (Boolean.TRUE.equals(req.resetToInitial)) {
            jdbc.update(
                    "UPDATE users SET password_hash = ?, must_change_password = TRUE, failed_login_attempts = 0, updated_at = NOW() WHERE id = ?",
                    INITIAL_PASSWORD_MARKER, id);
        } else if (req.resetPassword != null && !req.resetPassword.trim().isEmpty()) {
            jdbc.update(
                    "UPDATE users SET password_hash = ?, must_change_password = TRUE, failed_login_attempts = 0, updated_at = NOW() WHERE id = ?",
                    passwordEncoder.encode(req.resetPassword.trim()), id);
        }

        boolean isCenterScoped = !effectiveAff.superAdmin && effectiveAff.sub != null && effectiveAff.sub.centerScoped;
        if (req.assignedCustomers != null && isCenterScoped) {
            jdbc.update("UPDATE users SET assigned_customers = ?::jsonb, updated_at = NOW() WHERE id = ?",
                    toJsonList(req.assignedCustomers), id);
        }
        if (req.allowAgentGroup != null && isCenterScoped) {
            boolean allowAg = Boolean.TRUE.equals(req.allowAgentGroup);
            jdbc.update("UPDATE users SET allow_agent_group = ?, updated_at = NOW() WHERE id = ?", allowAg, id);
            if (existing.permissionOverrides.containsKey("agentgroup.manage")) {
                Map<String, Boolean> cleaned = new LinkedHashMap<>(existing.permissionOverrides);
                cleaned.remove("agentgroup.manage");
                jdbc.update("UPDATE users SET permission_overrides = ?::jsonb WHERE id = ?", toJsonOverrides(cleaned), id);
                existing.permissionOverrides = cleaned;
            }
        }
        if (req.allowApInfo != null && isCenterScoped) {
            boolean allowAp = Boolean.TRUE.equals(req.allowApInfo);
            jdbc.update("UPDATE users SET allow_ap_info = ?, updated_at = NOW() WHERE id = ?", allowAp, id);
            if (existing.permissionOverrides.containsKey("ap.read")) {
                Map<String, Boolean> cleaned = new LinkedHashMap<>(existing.permissionOverrides);
                cleaned.remove("ap.read");
                jdbc.update("UPDATE users SET permission_overrides = ?::jsonb WHERE id = ?", toJsonOverrides(cleaned), id);
                existing.permissionOverrides = cleaned;
            }
        }
        if (req.allowUnusedRead != null && isCenterScoped) {
            boolean allowUnused = Boolean.TRUE.equals(req.allowUnusedRead);
            jdbc.update("UPDATE users SET allow_unused_read = ?, updated_at = NOW() WHERE id = ?", allowUnused, id);
            if (existing.permissionOverrides.containsKey("unused.read")) {
                Map<String, Boolean> cleaned = new LinkedHashMap<>(existing.permissionOverrides);
                cleaned.remove("unused.read");
                jdbc.update("UPDATE users SET permission_overrides = ?::jsonb WHERE id = ?", toJsonOverrides(cleaned), id);
                existing.permissionOverrides = cleaned;
            }
        }
        if (req.permissionOverrides != null) {
            if ("admin".equalsIgnoreCase(uname)) {
                throw new IllegalArgumentException("기본 admin 계정의 권한은 제한할 수 없습니다.");
            }
            Map<String, Boolean> cleanOverrides = sanitizeOverrides(req.permissionOverrides, uname, effectiveRole, isCenterScoped);
            jdbc.update("UPDATE users SET permission_overrides = ?::jsonb, updated_at = NOW() WHERE id = ?",
                    toJsonOverrides(cleanOverrides), id);
            if (isCenterScoped) {
                boolean allowAg = cleanOverrides.containsKey("agentgroup.manage") && Boolean.TRUE.equals(cleanOverrides.get("agentgroup.manage"));
                boolean allowAp = cleanOverrides.containsKey("ap.read") && Boolean.TRUE.equals(cleanOverrides.get("ap.read"));
                boolean allowUnused = cleanOverrides.containsKey("unused.read") && Boolean.TRUE.equals(cleanOverrides.get("unused.read"));
                jdbc.update("UPDATE users SET allow_agent_group = ?, allow_ap_info = ?, allow_unused_read = ? WHERE id = ?", allowAg, allowAp, allowUnused, id);
            }
        }
        auditService.recordSimple("UPDATE", "Auth", "User", uname, "", "",
                "계정 정보 수정"
                        + (!isBlank(req.affiliationSubId) ? " (소속=" + effectiveAff.majorName + "/" + effectiveAff.sub.name + ")" : "")
                        + (req.allowAgentGroup != null ? " (AgentGroup배정=" + (Boolean.TRUE.equals(req.allowAgentGroup) ? "ON" : "OFF") + ")" : "")
                        + (req.allowApInfo != null ? " (AP정보=" + (Boolean.TRUE.equals(req.allowApInfo) ? "ON" : "OFF") + ")" : "")
                        + (req.allowUnusedRead != null ? " (미사용조회=" + (Boolean.TRUE.equals(req.allowUnusedRead) ? "ON" : "OFF") + ")" : "")
                        + (req.permissionOverrides != null ? " (개별 세부권한=" + req.permissionOverrides.size() + "건)" : "")
                        + (Boolean.TRUE.equals(req.resetToInitial) || (req.resetPassword != null && !req.resetPassword.trim().isEmpty()) ? " (비밀번호 초기화)" : ""));
        return getUserInfo(uname);
    }

    @Transactional
    public UserInfoDto deleteUser(long id, String actorUsername, boolean permanent) {
        purgeExpiredDeletedUsers();
        List<UserRow> rows = jdbc.query(
                String.format(USER_SELECT_COLS, "''") + "WHERE id = ?",
                this::mapUserRow, id);
        if (rows.isEmpty()) {
            throw new IllegalArgumentException("삭제할 사용자를 찾을 수 없습니다.");
        }
        UserRow target = rows.get(0);
        if ("admin".equalsIgnoreCase(target.username)) {
            throw new IllegalArgumentException("기본 admin 계정은 삭제할 수 없습니다.");
        }
        if (actorUsername != null && actorUsername.trim().equalsIgnoreCase(target.username)) {
            throw new IllegalArgumentException("현재 로그인 중인 본인 계정은 삭제할 수 없습니다.");
        }

        if (!permanent && target.deletedAt == null) {
            String actor = actorUsername != null ? actorUsername.trim() : "";
            jdbc.update(
                    "UPDATE users SET is_active = FALSE, deleted_at = NOW(), "
                    + "delete_scheduled_at = NOW() + INTERVAL '24 hours', deleted_by = ?, updated_at = NOW() WHERE id = ?",
                    actor, id);
            jdbc.update(
                    "UPDATE person_edit_requests SET status = 'REVOKED', revoked_at = NOW(), "
                    + "review_note = '계정 삭제 유예로 인한 자동 회수', updated_at = NOW() "
                    + "WHERE LOWER(requester_user) = LOWER(?) AND status IN ('PENDING', 'ACTIVE')",
                    target.username);
            auditService.recordSimple("DELETE", "Auth", "User", target.username, "", "",
                    "계정 삭제 유예 시작 (24시간 후 영구 삭제 예정, role=" + target.role + ")");
            return getUserInfo(target.username);
        }

        permanentlyEraseRow(target, actorUsername,
                "계정 영구 삭제 확정 (role=" + target.role + ", displayName=" + target.displayName + ")");
        return null;
    }

    @Transactional
    public UserInfoDto restoreUser(long id) {
        purgeExpiredDeletedUsers();
        List<UserRow> rows = jdbc.query(
                String.format(USER_SELECT_COLS, "''") + "WHERE id = ?",
                this::mapUserRow, id);
        if (rows.isEmpty()) {
            throw new IllegalArgumentException("복구할 사용자를 찾을 수 없습니다.");
        }
        UserRow target = rows.get(0);
        if (target.deletedAt == null) {
            throw new IllegalStateException("삭제 대기 상태가 아닌 계정입니다.");
        }
        jdbc.update(
                "UPDATE users SET is_active = TRUE, deleted_at = NULL, delete_scheduled_at = NULL, deleted_by = '', updated_at = NOW() WHERE id = ?",
                id);
        auditService.recordSimple("RESTORE", "Auth", "User", target.username, "", "",
                "삭제 대기 계정 복구 (role=" + target.role + ")");
        return getUserInfo(target.username);
    }

    private void permanentlyEraseRow(UserRow target, String operator, String auditDetail) {
        jdbc.update(
                "UPDATE person_edit_requests SET status = 'REVOKED', revoked_at = NOW(), "
                + "review_note = '계정 영구 삭제로 인한 자동 회수', updated_at = NOW() "
                + "WHERE LOWER(requester_user) = LOWER(?) AND status IN ('PENDING', 'ACTIVE')",
                target.username);
        jdbc.update("DELETE FROM user_preferences WHERE LOWER(username) = LOWER(?)", target.username);
        jdbc.update("DELETE FROM users WHERE id = ?", target.id);
        if (operator != null && !operator.isEmpty() && !"system".equals(operator)) {
            auditService.recordSimple("DELETE", "Auth", "User", target.username, "", "", auditDetail);
        } else {
            auditService.recordWithOperator("system", "DELETE", "Auth", "User", target.username, "", "", auditDetail, null);
        }
    }

    private static String normalizeRole(String raw) {
        String r = raw != null ? raw.trim().toUpperCase(Locale.ROOT) : "";
        if ("ADMIN".equals(r) || "OPERATOR".equals(r) || "STAFF".equals(r) || "VIEWER".equals(r)) {
            return r;
        }
        throw new IllegalArgumentException("지원하지 않는 권한 등급입니다: " + raw);
    }

    private UserRow mapUserRow(ResultSet rs, int rn) throws SQLException {
        UserRow u = new UserRow();
        u.id = rs.getLong("id");
        u.username = rs.getString("username");
        u.passwordHash = rs.getString("password_hash");
        u.displayName = rs.getString("display_name");
        u.role = rs.getString("role");
        u.affiliationMajorId = rs.getString("affiliation_major_id");
        u.affiliationSubId = rs.getString("affiliation_sub_id");
        u.isActive = rs.getBoolean("is_active");
        u.assignedCustomers = parseJsonList(rs.getString("assigned_customers"));
        u.restrictToAssigned = rs.getBoolean("restrict_to_assigned");
        u.allowAgentGroup = rs.getBoolean("allow_agent_group");
        u.allowApInfo = rs.getBoolean("allow_ap_info");
        u.allowUnusedRead = rs.getBoolean("allow_unused_read");
        u.permissionOverrides = parseJsonOverrides(rs.getString("permission_overrides"));
        u.mustChangePassword = rs.getBoolean("must_change_password");
        u.failedLoginAttempts = rs.getInt("failed_login_attempts");
        u.deletedAt = rs.getTimestamp("deleted_at");
        u.deleteScheduledAt = rs.getTimestamp("delete_scheduled_at");
        u.deletedBy = rs.getString("deleted_by");
        u.remainingDeleteSeconds = Math.max(0L, rs.getLong("remaining_delete_seconds"));
        u.lastLoginAt = rs.getTimestamp("last_login_at");
        u.createdAt = rs.getTimestamp("created_at");
        return u;
    }

    private Map<String, Boolean> parseJsonOverrides(String raw) {
        Map<String, Boolean> out = new LinkedHashMap<>();
        if (isBlank(raw)) return out;
        try {
            Map<String, Object> parsed = mapper.readValue(raw, new TypeReference<LinkedHashMap<String, Object>>() {});
            if (parsed != null) {
                for (Map.Entry<String, Object> e : parsed.entrySet()) {
                    if (e.getKey() != null && e.getValue() instanceof Boolean) {
                        out.put(e.getKey(), (Boolean) e.getValue());
                    }
                }
            }
        } catch (Exception ignored) {
        }
        return out;
    }

    private static Map<String, Boolean> sanitizeOverrides(
            Map<String, Boolean> input, String username, String role, boolean centerScoped) {
        Map<String, Boolean> clean = new LinkedHashMap<>();
        if (input == null || "admin".equalsIgnoreCase(username) || "ADMIN".equalsIgnoreCase(role)) return clean;
        for (Map.Entry<String, Boolean> e : input.entrySet()) {
            String key = e.getKey() != null ? e.getKey().trim() : "";
            Boolean val = e.getValue();
            if (key.isEmpty() || val == null || key.startsWith("admin.")) continue;
            if ("person.temp_grant".equals(key) && centerScoped) continue;
            clean.put(key, val);
        }
        return clean;
    }

    private String toJsonOverrides(Map<String, Boolean> overrides) {
        if (overrides == null || overrides.isEmpty()) return "{}";
        try {
            return mapper.writeValueAsString(overrides);
        } catch (Exception ex) {
            return "{}";
        }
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

    private UserInfoDto toDto(UserRow u) {
        SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd HH:mm:ss");
        ResolvedAffiliation aff = rbacService.resolveAffiliationForUser(
                u.username, u.role, u.affiliationMajorId, u.affiliationSubId);
        UserInfoDto d = new UserInfoDto();
        d.id = u.id;
        d.username = u.username;
        d.displayName = u.displayName;
        d.role = aff.superAdmin ? "ADMIN" : RbacAndPrefsService.deriveCompatRole(aff.sub);
        d.affiliationMajorId = aff.majorId;
        d.affiliationMajorName = aff.majorName;
        d.affiliationSubId = aff.sub != null ? aff.sub.id : "";
        d.affiliationSubName = aff.sub != null ? aff.sub.name : "";
        d.centerScoped = !aff.superAdmin && aff.sub != null && aff.sub.centerScoped;
        d.isActive = u.isActive;
        d.assignedCustomers = u.assignedCustomers != null ? new ArrayList<>(u.assignedCustomers) : Collections.emptyList();
        d.restrictToAssigned = d.centerScoped;
        d.allowAgentGroup = u.allowAgentGroup;
        d.allowApInfo = u.allowApInfo;
        d.allowUnusedRead = u.allowUnusedRead;
        d.permissionOverrides = u.permissionOverrides != null ? new LinkedHashMap<>(u.permissionOverrides) : new LinkedHashMap<>();
        d.mustChangePassword = u.mustChangePassword;
        d.failedLoginAttempts = u.failedLoginAttempts;
        d.deletedAt = u.deletedAt != null ? sdf.format(u.deletedAt) : "";
        d.deleteScheduledAt = u.deleteScheduledAt != null ? sdf.format(u.deleteScheduledAt) : "";
        d.deletedBy = u.deletedBy != null ? u.deletedBy : "";
        d.remainingDeleteSeconds = u.remainingDeleteSeconds;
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
        String affiliationMajorId = "";
        String affiliationSubId = "";
        boolean isActive;
        List<String> assignedCustomers = new ArrayList<>();
        boolean restrictToAssigned;
        boolean allowAgentGroup;
        boolean allowApInfo;
        boolean allowUnusedRead;
        Map<String, Boolean> permissionOverrides = new LinkedHashMap<>();
        boolean mustChangePassword;
        int failedLoginAttempts;
        Timestamp deletedAt;
        Timestamp deleteScheduledAt;
        String deletedBy;
        long remainingDeleteSeconds;
        Timestamp lastLoginAt;
        Timestamp createdAt;
    }
}
