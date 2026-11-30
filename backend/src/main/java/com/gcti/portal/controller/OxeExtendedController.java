package com.gcti.portal.controller;

import com.gcti.portal.dto.OxeExtendedDtos.OxeCheckRequest;
import com.gcti.portal.dto.OxeExtendedDtos.OxeCheckResponse;
import com.gcti.portal.dto.OxeExtendedDtos.OxeExecuteRequest;
import com.gcti.portal.dto.OxeExtendedDtos.OxeExecuteResponse;
import com.gcti.portal.dto.OxeExtendedDtos.OxeSshStatusResponse;
import com.gcti.portal.dto.OxeExtendedDtos.OxeSshTestRequest;
import com.gcti.portal.dto.OxeExtendedDtos.OxeSshTestResponse;
import com.gcti.portal.dto.OxeExtendedDtos.OxeUnifiedValidateRequest;
import com.gcti.portal.dto.OxeExtendedDtos.OxeUnifiedValidateResponse;
import com.gcti.portal.service.OxeSshService;
import com.gcti.portal.service.OxeUnifiedService;
import com.gcti.portal.service.RbacAndPrefsService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/oxe")
public class OxeExtendedController {

    private final OxeUnifiedService unifiedService;
    private final OxeSshService sshService;
    private final RbacAndPrefsService rbac;

    public OxeExtendedController(
            OxeUnifiedService unifiedService,
            OxeSshService sshService,
            RbacAndPrefsService rbac) {
        this.unifiedService = unifiedService;
        this.sshService = sshService;
        this.rbac = rbac;
    }

    @PostMapping("/validate-unified")
    public OxeUnifiedValidateResponse validateUnified(@RequestBody(required = false) OxeUnifiedValidateRequest req) {
        rbac.requirePermission("provision.read");
        return unifiedService.validateUnified(req != null ? req.raw : "");
    }

    @GetMapping("/ssh-status")
    public OxeSshStatusResponse sshStatus() {
        rbac.requirePermission("provision.read");
        return sshService.getStatus();
    }

    @PostMapping("/ssh-test")
    public OxeSshTestResponse sshTest(@RequestBody(required = false) OxeSshTestRequest req) {
        rbac.requirePermission("admin.infra");
        return sshService.testConnection(req);
    }

    @PostMapping("/check")
    public OxeCheckResponse check(@RequestBody(required = false) OxeCheckRequest req) {
        rbac.requirePermission("provision.read");
        return sshService.checkPbx(req != null ? req : new OxeCheckRequest());
    }

    @PostMapping("/execute")
    public OxeExecuteResponse execute(@RequestBody(required = false) OxeExecuteRequest req) {
        rbac.requirePermission("provision.write");
        return sshService.executeOxe(req != null ? req : new OxeExecuteRequest());
    }
}
