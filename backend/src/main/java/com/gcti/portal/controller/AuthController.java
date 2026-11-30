package com.gcti.portal.controller;

import com.gcti.portal.dto.AuthDtos.ChangePasswordRequest;
import com.gcti.portal.dto.AuthDtos.CheckUsernameRequest;
import com.gcti.portal.dto.AuthDtos.CheckUsernameResponse;
import com.gcti.portal.dto.AuthDtos.CompleteInitialPasswordRequest;
import com.gcti.portal.dto.AuthDtos.CreateUserRequest;
import com.gcti.portal.dto.AuthDtos.LoginRequest;
import com.gcti.portal.dto.AuthDtos.LoginResponse;
import com.gcti.portal.dto.AuthDtos.UpdateUserRequest;
import com.gcti.portal.dto.AuthDtos.UserInfoDto;
import com.gcti.portal.service.AuditService;
import com.gcti.portal.service.AuthService;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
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

    public AuthController(AuthService authService, AuditService auditService) {
        this.authService = authService;
        this.auditService = auditService;
    }

    @PostMapping("/auth/check-username")
    public CheckUsernameResponse checkUsername(@RequestBody CheckUsernameRequest req) {
        return authService.checkUsername(req != null ? req.username : "");
    }

    @PostMapping("/auth/login")
    public LoginResponse login(@RequestBody LoginRequest req) {
        return authService.login(req);
    }

    @PostMapping("/auth/complete-initial-password")
    public LoginResponse completeInitialPassword(
            Authentication auth,
            @RequestBody CompleteInitialPasswordRequest req) {
        return authService.completeInitialPassword(String.valueOf(auth.getPrincipal()), req);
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

    @PostMapping("/auth/logout")
    public Map<String, Object> logout(Authentication auth) {
        if (auth != null && auth.getPrincipal() != null) {
            auditService.recordWithOperator(String.valueOf(auth.getPrincipal()),
                    "LOGOUT", "Portal", "User", String.valueOf(auth.getPrincipal()),
                    "", "", "로그아웃", null);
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
