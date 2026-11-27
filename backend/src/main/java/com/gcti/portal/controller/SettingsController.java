package com.gcti.portal.controller;

import com.gcti.portal.dto.SettingsDtos.PortalSettingsResponse;
import com.gcti.portal.dto.SettingsDtos.PortalSettingsUpdateRequest;
import com.gcti.portal.service.RbacAndPrefsService;
import com.gcti.portal.service.SettingsService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/settings")
public class SettingsController {

    private final SettingsService settingsService;
    private final RbacAndPrefsService rbac;

    public SettingsController(SettingsService settingsService, RbacAndPrefsService rbac) {
        this.settingsService = settingsService;
        this.rbac = rbac;
    }

    @GetMapping
    public PortalSettingsResponse getSettings() {
        rbac.requirePermission("admin.infra");
        return settingsService.getAllSettings();
    }

    @PutMapping
    public PortalSettingsResponse updateSettings(@RequestBody PortalSettingsUpdateRequest req) {
        rbac.requirePermission("admin.infra");
        return settingsService.updateSettings(req);
    }
}
