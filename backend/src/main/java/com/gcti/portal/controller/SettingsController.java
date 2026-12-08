package com.gcti.portal.controller;

import com.gcti.portal.dto.SettingsDtos.PortalSettingsResponse;
import com.gcti.portal.dto.SettingsDtos.PortalSettingsUpdateRequest;
import com.gcti.portal.service.ApProvisionService;
import com.gcti.portal.service.OxeSshService;
import com.gcti.portal.service.RbacAndPrefsService;
import com.gcti.portal.service.RecseeService;
import com.gcti.portal.service.SettingsService;
import com.gcti.portal.service.UnusedResourceService;
import com.gcti.portal.service.VoistoreSttService;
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
    private final RecseeService recseeService;
    private final UnusedResourceService unusedResourceService;
    private final VoistoreSttService sttService;
    private final ApProvisionService apService;
    private final RbacAndPrefsService rbac;

    public SettingsController(
            SettingsService settingsService,
            OxeSshService oxeSshService,
            RecseeService recseeService,
            UnusedResourceService unusedResourceService,
            VoistoreSttService sttService,
            ApProvisionService apService,
            RbacAndPrefsService rbac) {
        this.settingsService = settingsService;
        this.oxeSshService = oxeSshService;
        this.recseeService = recseeService;
        this.unusedResourceService = unusedResourceService;
        this.sttService = sttService;
        this.apService = apService;
        this.rbac = rbac;
    }

    @GetMapping
    public PortalSettingsResponse getSettings() {
        rbac.requirePermission("admin.infra");
        PortalSettingsResponse resp = settingsService.getAllSettings();
        oxeSshService.enrichOxeSettingsView(resp.oxe);
        recseeService.enrichSettingsView(resp.recsee);
        unusedResourceService.enrichRecseeDbSettingsView(resp.recseeDb);
        sttService.enrichSettingsView(resp.stt);
        apService.enrichSettingsView(resp.ap);
        return resp;
    }

    @PutMapping
    public PortalSettingsResponse updateSettings(@RequestBody PortalSettingsUpdateRequest req) {
        rbac.requirePermission("admin.infra");
        if (req != null && req.oxe != null) {
            oxeSshService.saveSecretsFromSettingsMap(req.oxe);
        }
        if (req != null && req.recsee != null) {
            recseeService.saveSecretsFromSettingsMap(req.recsee);
        }
        if (req != null && req.recseeDb != null) {
            unusedResourceService.saveRecseeDbSecretsFromSettingsMap(req.recseeDb);
        }
        if (req != null && req.stt != null) {
            sttService.saveSecretsFromSettingsMap(req.stt);
        }
        if (req != null && req.ap != null) {
            apService.saveSecretsFromSettingsMap(req.ap);
        }
        PortalSettingsResponse resp = settingsService.updateSettings(req);
        oxeSshService.enrichOxeSettingsView(resp.oxe);
        recseeService.enrichSettingsView(resp.recsee);
        unusedResourceService.enrichRecseeDbSettingsView(resp.recseeDb);
        sttService.enrichSettingsView(resp.stt);
        apService.enrichSettingsView(resp.ap);
        return resp;
    }
}
