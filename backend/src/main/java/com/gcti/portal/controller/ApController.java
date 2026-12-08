package com.gcti.portal.controller;

import com.gcti.portal.ccp.service.CcpTopologyService;
import com.gcti.portal.dto.ApDtos.ApAgentDto;
import com.gcti.portal.dto.ApDtos.ApBatchCreateRequest;
import com.gcti.portal.dto.ApDtos.ApBatchCreateResponse;
import com.gcti.portal.dto.ApDtos.ApBatchDeleteRequest;
import com.gcti.portal.dto.ApDtos.ApBatchDeleteResponse;
import com.gcti.portal.dto.ApDtos.ApBatchResultItem;
import com.gcti.portal.dto.ApDtos.ApBatchUpdateRequest;
import com.gcti.portal.dto.ApDtos.ApContextResponse;
import com.gcti.portal.dto.ApDtos.ApRegistryDeleteRequest;
import com.gcti.portal.dto.ApDtos.ApRegistryResponse;
import com.gcti.portal.dto.ApDtos.ApRegistrySaveRequest;
import com.gcti.portal.dto.ApDtos.ApResetPasswordRequest;
import com.gcti.portal.dto.ApDtos.ApTestRequest;
import com.gcti.portal.dto.ApDtos.ApTestResponse;
import com.gcti.portal.service.ApProvisionService;
import com.gcti.portal.service.RbacAndPrefsService;
import java.util.ArrayList;
import java.util.List;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * REST endpoints for LBUcess Omni AP integration (connection test, metadata context,
 * pre-CTI registration + agent provisioning, updates, password resets, and deletions).
 */
@RestController
@RequestMapping("/api/ap")
public class ApController {

    private final ApProvisionService apService;
    private final CcpTopologyService ccpTopologyService;
    private final RbacAndPrefsService rbac;

    public ApController(ApProvisionService apService, CcpTopologyService ccpTopologyService, RbacAndPrefsService rbac) {
        this.apService = apService;
        this.ccpTopologyService = ccpTopologyService;
        this.rbac = rbac;
    }

    @GetMapping("/registry")
    public ApRegistryResponse getRegistry() {
        rbac.requirePermission("admin.infra");
        return apService.getRegistry();
    }

    @PostMapping("/registry/save")
    public ApRegistryResponse saveRegistry(@RequestBody ApRegistrySaveRequest req) {
        rbac.requirePermission("admin.infra");
        ApRegistryResponse resp = apService.saveRegistryEntry(req);
        ccpTopologyService.syncApUrlsInSnapshot();
        return resp;
    }

    @PostMapping("/registry/delete")
    public ApRegistryResponse deleteRegistry(@RequestBody ApRegistryDeleteRequest req) {
        rbac.requirePermission("admin.infra");
        ApRegistryResponse resp = apService.deleteRegistryEntry(req);
        ccpTopologyService.syncApUrlsInSnapshot();
        return resp;
    }

    @PostMapping("/test")
    public ApTestResponse testConnection(@RequestBody(required = false) ApTestRequest req) {
        rbac.requirePermission("admin.infra");
        return apService.testConnection(req);
    }

    @GetMapping("/context")
    public ApContextResponse getContext(
            @RequestParam(value = "customerName", required = false, defaultValue = "") String customerName,
            @RequestParam(value = "overrideApUrl", required = false, defaultValue = "") String overrideApUrl) {
        rbac.requirePermission("ap.read");
        ApContextResponse resp = apService.loadContext(customerName, overrideApUrl);
        if (resp != null && rbac.isCurrentUserCenterScoped() && resp.existingAgents != null) {
            List<ApAgentDto> filtered = new ArrayList<>();
            for (ApAgentDto ag : resp.existingAgents) {
                if (!ApProvisionService.isSystemAdminApAccount(ag)) {
                    filtered.add(ag);
                }
            }
            resp.existingAgents = filtered;
        }
        return resp;
    }

    @PostMapping("/agents/batch-create")
    public ApBatchCreateResponse batchCreate(@RequestBody ApBatchCreateRequest req) {
        rbac.requirePermission("person.manage");
        rbac.requirePermission("ap.read");
        return apService.batchCreateAgents(req);
    }

    @PostMapping("/agents/batch-update")
    public ApBatchCreateResponse batchUpdate(@RequestBody ApBatchUpdateRequest req) {
        rbac.requirePermission("person.manage");
        rbac.requirePermission("ap.read");
        return apService.batchUpdate(req);
    }

    @PostMapping("/agents/batch-delete")
    public ApBatchDeleteResponse batchDelete(@RequestBody ApBatchDeleteRequest req) {
        rbac.requirePermission("person.manage");
        rbac.requirePermission("ap.read");
        return apService.batchDelete(req);
    }

    @PostMapping("/agents/reset-password")
    public ApBatchResultItem resetPassword(@RequestBody ApResetPasswordRequest req) {
        rbac.requirePermission("person.manage");
        rbac.requirePermission("ap.read");
        return apService.resetAgentPassword(req);
    }
}
