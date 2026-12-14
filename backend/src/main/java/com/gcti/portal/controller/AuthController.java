package com.gcti.portal.controller;

import com.gcti.portal.dto.AuthDtos.ActiveSessionsResponse;
import com.gcti.portal.dto.AuthDtos.ChangePasswordRequest;
import com.gcti.portal.dto.AuthDtos.CheckUsernameRequest;
import com.gcti.portal.dto.AuthDtos.CheckUsernameResponse;
import com.gcti.portal.dto.AuthDtos.CompleteInitialPasswordRequest;
import com.gcti.portal.dto.AuthDtos.CreateUserRequest;
import com.gcti.portal.dto.AuthDtos.ForceLogoutResponse;
import com.gcti.portal.dto.AuthDtos.IpAllowlistAddRequest;
import com.gcti.portal.dto.AuthDtos.IpAllowlistMemoRequest;
import com.gcti.portal.dto.AuthDtos.IpAllowlistRemoveRequest;
import com.gcti.portal.dto.AuthDtos.IpAllowlistResponse;
import com.gcti.portal.dto.AuthDtos.LoginRequest;
import com.gcti.portal.dto.AuthDtos.LoginResponse;
import com.gcti.portal.dto.AuthDtos.LogoutRequest;
import com.gcti.portal.dto.AuthDtos.SessionKeepaliveResponse;
import com.gcti.portal.dto.AuthDtos.SessionPolicyDto;
import com.gcti.portal.dto.AuthDtos.SessionPolicyUpdateRequest;
import com.gcti.portal.dto.AuthDtos.UpdateUserRequest;
import com.gcti.portal.dto.AuthDtos.UserInfoDto;
import com.gcti.portal.service.ActiveSessionService;
import com.gcti.portal.service.AuditService;
import com.gcti.portal.service.AuthService;
import com.gcti.portal.service.IpAllowlistService;
import com.gcti.portal.service.RbacAndPrefsService;
import com.gcti.portal.service.SessionSecurityService;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import javax.servlet.http.HttpServletRequest;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api")
public class AuthController {

    private final AuthService authService;
    private final AuditService auditService;
    private final SessionSecurityService sessionSecurityService;
    private final IpAllowlistService ipAllowlistService;
    private final RbacAndPrefsService rbacService;
    private final ActiveSessionService activeSessionService;

    public AuthController(
            AuthService authService,
            AuditService auditService,
            SessionSecurityService sessionSecurityService,
            IpAllowlistService ipAllowlistService,
            RbacAndPrefsService rbacService,
            ActiveSessionService activeSessionService) {
        this.authService = authService;
        this.auditService = auditService;
        this.sessionSecurityService = sessionSecurityService;
        this.ipAllowlistService = ipAllowlistService;
        this.rbacService = rbacService;
        this.activeSessionService = activeSessionService;
    }

    @PostMapping("/auth/check-username")
    public CheckUsernameResponse checkUsername(@RequestBody CheckUsernameRequest req) {
        return authService.checkUsername(req != null ? req.username : "");
    }

    @PostMapping("/auth/login")
    public LoginResponse login(@RequestBody LoginRequest req, HttpServletRequest request) {
        LoginResponse resp = authService.login(req);
        if (resp != null && resp.token != null && !resp.token.isEmpty() && resp.user != null) {
            activeSessionService.recordLogin(
                    resp.user.username,
                    resolveClientIp(request),
                    request != null ? request.getHeader("User-Agent") : "",
                    resp.tokenExpiresAt != null ? resp.tokenExpiresAt : 0L);
        }
        return resp;
    }

    @PostMapping("/auth/complete-initial-password")
    public LoginResponse completeInitialPassword(
            Authentication auth,
            HttpServletRequest request,
            @RequestBody CompleteInitialPasswordRequest req) {
        LoginResponse resp = authService.completeInitialPassword(String.valueOf(auth.getPrincipal()), req);
        if (resp != null && resp.token != null && !resp.token.isEmpty() && resp.user != null) {
            activeSessionService.recordLogin(
                    resp.user.username,
                    resolveClientIp(request),
                    request != null ? request.getHeader("User-Agent") : "",
                    resp.tokenExpiresAt != null ? resp.tokenExpiresAt : 0L);
        }
        return resp;
    }

    @GetMapping("/auth/me")
    public UserInfoDto me(Authentication auth) {
        return authService.getUserInfo(String.valueOf(auth.getPrincipal()));
    }

    @PostMapping("/auth/change-password")
    public Map<String, Object> changePassword(Authentication auth, @RequestBody ChangePasswordRequest req) {
        authService.changePassword(String.valueOf(auth.getPrincipal()), req);
        return Collections.singletonMap("ok", Boolean.TRUE);
    }

    @GetMapping("/auth/session-policy")
    public SessionPolicyDto getSessionPolicy() {
        return sessionSecurityService.getPolicy();
    }

    @PostMapping("/auth/keepalive")
    public SessionKeepaliveResponse keepalive(Authentication auth) {
        return authService.keepalive(String.valueOf(auth.getPrincipal()));
    }

    @GetMapping("/admin/session-policy")
    public SessionPolicyDto getAdminSessionPolicy() {
        rbacService.requirePermission("admin.infra");
        return sessionSecurityService.getPolicy();
    }

    @PutMapping("/admin/session-policy")
    public SessionPolicyDto updateAdminSessionPolicy(@RequestBody SessionPolicyUpdateRequest req) {
        rbacService.requirePermission("admin.infra");
        return sessionSecurityService.updatePolicy(req);
    }

    @GetMapping("/admin/ip-allowlist")
    public IpAllowlistResponse getIpAllowlist(Authentication auth, HttpServletRequest request) {
        rbacService.requirePermission("admin.infra");
        String principal = auth != null ? String.valueOf(auth.getPrincipal()) : "";
        return ipAllowlistService.getAllowlist(principal, resolveClientIp(request));
    }

    @PostMapping("/admin/ip-allowlist/add")
    public IpAllowlistResponse addIpAllowlist(
            Authentication auth,
            HttpServletRequest request,
            @RequestBody IpAllowlistAddRequest req) {
        rbacService.requirePermission("admin.infra");
        String principal = auth != null ? String.valueOf(auth.getPrincipal()) : "";
        return ipAllowlistService.addAllowlist(principal, resolveClientIp(request), req);
    }

    @PutMapping("/admin/ip-allowlist/memo")
    public IpAllowlistResponse updateIpAllowlistMemo(
            Authentication auth,
            HttpServletRequest request,
            @RequestBody IpAllowlistMemoRequest req) {
        rbacService.requirePermission("admin.infra");
        String principal = auth != null ? String.valueOf(auth.getPrincipal()) : "";
        return ipAllowlistService.updateMemo(principal, resolveClientIp(request), req);
    }

    @PostMapping("/admin/ip-allowlist/remove")
    public IpAllowlistResponse removeIpAllowlist(
            Authentication auth,
            HttpServletRequest request,
            @RequestBody IpAllowlistRemoveRequest req) {
        rbacService.requirePermission("admin.infra");
        String principal = auth != null ? String.valueOf(auth.getPrincipal()) : "";
        return ipAllowlistService.removeAllowlist(principal, resolveClientIp(request), req);
    }

    private static String resolveClientIp(HttpServletRequest request) {
        if (request == null) return "";
        String xReal = request.getHeader("X-Real-IP");
        if (xReal != null && !xReal.trim().isEmpty()) {
            return xReal.trim();
        }
        String xff = request.getHeader("X-Forwarded-For");
        if (xff != null && !xff.trim().isEmpty()) {
            return xff.split(",", 2)[0].trim();
        }
        return request.getRemoteAddr() != null ? request.getRemoteAddr().trim() : "";
    }

    @GetMapping("/admin/sessions")
    public ActiveSessionsResponse getActiveSessions(Authentication auth) {
        rbacService.requirePermission("admin.users");
        String principal = auth != null && auth.getPrincipal() != null ? String.valueOf(auth.getPrincipal()) : "";
        return activeSessionService.getActiveSessions(principal);
    }

    @PostMapping("/admin/sessions/{username}/force-logout")
    public ForceLogoutResponse forceLogoutUser(
            Authentication auth,
            @PathVariable String username) {
        rbacService.requirePermission("admin.users");
        String actor = auth != null && auth.getPrincipal() != null ? String.valueOf(auth.getPrincipal()) : "admin";
        return activeSessionService.forceLogout(username, actor);
    }

    @PostMapping("/auth/logout")
    public Map<String, Object> logout(
            Authentication auth,
            @RequestBody(required = false) LogoutRequest req) {
        if (auth != null && auth.getPrincipal() != null) {
            String principal = String.valueOf(auth.getPrincipal());
            activeSessionService.recordLogout(principal);
            String detail = "로그아웃";
            if (req != null && "IDLE_TIMEOUT".equalsIgnoreCase(req.reason)) {
                int mins = req.idleMinutes != null && req.idleMinutes > 0
                        ? req.idleMinutes
                        : sessionSecurityService.getPolicy().idleTimeoutMinutes;
                detail = "자동 로그아웃 (미사용 " + mins + "분 경과)";
            }
            auditService.recordWithOperator(principal,
                    "LOGOUT", "Portal", "User", principal,
                    "", "", detail, null);
        }
        return Collections.singletonMap("ok", Boolean.TRUE);
    }

    @GetMapping("/users")
    public List<UserInfoDto> listUsers() {
        return authService.listUsers();
    }

    @PostMapping("/users")
    public UserInfoDto createUser(@RequestBody CreateUserRequest req) {
        return authService.createUser(req);
    }

    @PutMapping("/users/{id}")
    public UserInfoDto updateUser(@PathVariable long id, @RequestBody UpdateUserRequest req) {
        return authService.updateUser(id, req);
    }

    @DeleteMapping("/users/{id}")
    public Map<String, Object> deleteUser(
            Authentication auth,
            @PathVariable long id,
            @RequestParam(defaultValue = "false") boolean permanent) {
        UserInfoDto updated = authService.deleteUser(id, auth != null ? String.valueOf(auth.getPrincipal()) : "", permanent);
        Map<String, Object> resp = new LinkedHashMap<>();
        resp.put("deleted", Boolean.TRUE);
        resp.put("permanent", permanent || updated == null);
        if (updated != null) {
            resp.put("user", updated);
        }
        return resp;
    }

    @PostMapping("/users/{id}/restore")
    public UserInfoDto restoreUser(@PathVariable long id) {
        return authService.restoreUser(id);
    }
}
