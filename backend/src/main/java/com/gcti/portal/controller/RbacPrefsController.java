package com.gcti.portal.controller;

import com.gcti.portal.dto.RbacDtos.AffiliationMajorDto;
import com.gcti.portal.dto.RbacDtos.MyPermissionsResponse;
import com.gcti.portal.dto.RbacDtos.RbacPermissionRowDto;
import com.gcti.portal.dto.RbacDtos.UnusedResourceConnectorsResponse;
import com.gcti.portal.service.RbacAndPrefsService;
import java.util.List;
import java.util.Map;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api")
public class RbacPrefsController {

    private final RbacAndPrefsService rbacService;

    public RbacPrefsController(RbacAndPrefsService rbacService) {
        this.rbacService = rbacService;
    }

    @GetMapping("/rbac/my-permissions")
    public MyPermissionsResponse myPermissions() {
        return rbacService.getMyPermissions();
    }

    @GetMapping("/admin/rbac")
    public List<RbacPermissionRowDto> getMatrix() {
        rbacService.requirePermission("admin.users");
        return rbacService.getMatrix();
    }

    @PutMapping("/admin/rbac")
    public List<RbacPermissionRowDto> saveMatrix(@RequestBody List<RbacPermissionRowDto> rows) {
        rbacService.requirePermission("admin.users");
        return rbacService.saveMatrix(rows);
    }

    @GetMapping("/admin/affiliations")
    public List<AffiliationMajorDto> getAffiliations() {
        rbacService.requirePermission("admin.users");
        return rbacService.getAffiliations();
    }

    @PutMapping("/admin/affiliations")
    public List<AffiliationMajorDto> saveAffiliations(@RequestBody List<AffiliationMajorDto> catalog) {
        rbacService.requirePermission("admin.users");
        return rbacService.saveAffiliations(catalog);
    }

    @GetMapping("/preferences/me")
    public Map<String, Object> getMyPreferences(Authentication auth) {
        return rbacService.getUserPreferences(String.valueOf(auth.getPrincipal()));
    }

    @PutMapping("/preferences/me")
    public Map<String, Object> saveMyPreferences(Authentication auth, @RequestBody Map<String, Object> body) {
        return rbacService.saveUserPreferences(String.valueOf(auth.getPrincipal()), body);
    }

    @GetMapping("/resources/connectors")
    public UnusedResourceConnectorsResponse getConnectors() {
        return rbacService.getUnusedResourceConnectors();
    }
}
