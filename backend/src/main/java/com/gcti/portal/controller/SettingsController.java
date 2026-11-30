package com.gcti.portal.controller;

import com.gcti.portal.dto.SettingsDtos.PortalSettingsResponse;
import com.gcti.portal.dto.SettingsDtos.PortalSettingsUpdateRequest;
import com.gcti.portal.service.OxeSshService;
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
    private final OxeSshService oxeSshService;
    private final RbacAndPrefsService rbac;

    public SettingsController(SettingsService settingsService, OxeSshService oxeSshService, RbacAndPrefsService rbac) {
        this.settingsService = settingsService;
        this.oxeSshService = oxeSshService;
        this.rbac = rbac;
    }

    @GetMapping
    public PortalSettingsResponse getSettings() {
        rbac.requirePermission("admin.infra");
        PortalSettingsResponse resp = settingsService.getAllSettings();
        oxeSshService.enrichOxeSettingsView(resp.oxe);
        return resp;
    }

    @PutMapping
    public PortalSettingsResponse updateSettings(@RequestBody PortalSettingsUpdateRequest req) {
        rbac.requirePermission("admin.infra");
        if (req != null && req.oxe != null) {
            oxeSshService.saveSecretsFromSettingsMap(req.oxe);
        }
        PortalSettingsResponse resp = settingsService.updateSettings(req);
        oxeSshService.enrichOxeSettingsView(resp.oxe);
        return resp;
    }
}
