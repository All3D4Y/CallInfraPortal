package com.gcti.portal.controller;

import com.gcti.portal.dto.OxeDtos.OxeCheckCmdRequest;
import com.gcti.portal.dto.OxeDtos.OxeCheckCmdResponse;
import com.gcti.portal.dto.OxeDtos.OxeScriptRequest;
import com.gcti.portal.dto.OxeDtos.OxeScriptResponse;
import com.gcti.portal.dto.OxeDtos.OxeValidateRequest;
import com.gcti.portal.dto.OxeDtos.OxeValidateResponse;
import com.gcti.portal.service.OxeScriptService;
import com.gcti.portal.service.OxeSshService;
import com.gcti.portal.service.RbacAndPrefsService;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/oxe")
public class OxeController {

    private final OxeScriptService oxeService;
    private final OxeSshService oxeSshService;
    private final RbacAndPrefsService rbac;

    public OxeController(OxeScriptService oxeService, OxeSshService oxeSshService, RbacAndPrefsService rbac) {
        this.oxeService = oxeService;
        this.oxeSshService = oxeSshService;
        this.rbac = rbac;
    }

    @PostMapping("/validate")
    public OxeValidateResponse validate(@RequestBody(required = false) OxeValidateRequest req) {
        rbac.requirePermission("provision.read");
        return oxeService.validate(req != null ? req : new OxeValidateRequest());
    }

    @PostMapping("/generate")
    public OxeScriptResponse generate(
            @RequestBody OxeScriptRequest req,
            @RequestParam(defaultValue = "true") boolean recordAudit) {
        rbac.requirePermission("provision.read");
        if (req != null) {
            oxeSshService.applyEffectiveProfiles(req);
        }
        return oxeService.buildAndValidate(req, recordAudit);
    }

    @PostMapping("/check-cmd")
    public OxeCheckCmdResponse checkCmd(@RequestBody(required = false) OxeCheckCmdRequest req) {
        rbac.requirePermission("provision.read");
        return oxeService.buildCheckCommand(req != null ? req : new OxeCheckCmdRequest());
    }
}
