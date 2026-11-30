package com.gcti.portal.controller;

import com.gcti.portal.dto.TempPermissionDtos.ApproveTempPermissionRequest;
import com.gcti.portal.dto.TempPermissionDtos.CreateTempPermissionRequest;
import com.gcti.portal.dto.TempPermissionDtos.DirectGrantTempPermissionRequest;
import com.gcti.portal.dto.TempPermissionDtos.ModifyTempGrantDurationRequest;
import com.gcti.portal.dto.TempPermissionDtos.MyTempPermissionStatusResponse;
import com.gcti.portal.dto.TempPermissionDtos.PendingCountResponse;
import com.gcti.portal.dto.TempPermissionDtos.RejectTempPermissionRequest;
import com.gcti.portal.dto.TempPermissionDtos.TempPermissionAdminListResponse;
import com.gcti.portal.dto.TempPermissionDtos.TempPermissionRequestDto;
import com.gcti.portal.dto.TempPermissionDtos.UpdateDurationPresetsRequest;
import com.gcti.portal.service.RbacAndPrefsService;
import com.gcti.portal.service.TempPermissionService;
import java.util.List;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/temp-permissions")
public class TempPermissionController {

    private final TempPermissionService tempPermService;
    private final RbacAndPrefsService rbac;

    public TempPermissionController(TempPermissionService tempPermService, RbacAndPrefsService rbac) {
        this.tempPermService = tempPermService;
        this.rbac = rbac;
    }

    @GetMapping("/presets")
    public List<Integer> getPresets() {
        return tempPermService.getDurationPresets();
    }

    @PutMapping("/presets")
    public List<Integer> updatePresets(@RequestBody UpdateDurationPresetsRequest req) {
        rbac.requirePermission("person.temp_grant");
        return tempPermService.updateDurationPresets(req != null ? req.durationPresets : null);
    }

    @GetMapping("/my-status")
    public MyTempPermissionStatusResponse myStatus(
            Authentication auth,
            @RequestParam(required = false, defaultValue = "") String customerName) {
        requirePersonReadOrManage();
        return tempPermService.getMyStatus(String.valueOf(auth.getPrincipal()), customerName);
    }

    @PostMapping("/requests")
    public TempPermissionRequestDto createRequest(
            Authentication auth,
            @RequestBody CreateTempPermissionRequest req) {
        requirePersonReadOrManage();
        return tempPermService.submitRequest(String.valueOf(auth.getPrincipal()), req);
    }

    @PostMapping("/requests/{id}/cancel")
    public TempPermissionRequestDto cancelRequest(Authentication auth, @PathVariable long id) {
        requirePersonReadOrManage();
        return tempPermService.cancelOwnRequest(String.valueOf(auth.getPrincipal()), id);
    }

    @GetMapping("/pending-count")
    public PendingCountResponse pendingCount() {
        if (!rbac.hasPermission("person.temp_grant")) {
            return new PendingCountResponse();
        }
        return tempPermService.getPendingCount();
    }

    @GetMapping("/requests")
    public TempPermissionAdminListResponse listAll() {
        rbac.requirePermission("person.temp_grant");
        return tempPermService.listAllForAdmin();
    }

    @PostMapping("/requests/{id}/approve")
    public TempPermissionRequestDto approve(
            Authentication auth,
            @PathVariable long id,
            @RequestBody(required = false) ApproveTempPermissionRequest req) {
        rbac.requirePermission("person.temp_grant");
        return tempPermService.approveRequest(String.valueOf(auth.getPrincipal()), id, req);
    }

    @PostMapping("/requests/{id}/reject")
    public TempPermissionRequestDto reject(
            Authentication auth,
            @PathVariable long id,
            @RequestBody(required = false) RejectTempPermissionRequest req) {
        rbac.requirePermission("person.temp_grant");
        return tempPermService.rejectRequest(String.valueOf(auth.getPrincipal()), id, req != null ? req.reviewNote : "");
    }

    @PutMapping("/requests/{id}/duration")
    public TempPermissionRequestDto modifyDuration(
            Authentication auth,
            @PathVariable long id,
            @RequestBody ModifyTempGrantDurationRequest req) {
        rbac.requirePermission("person.temp_grant");
        return tempPermService.modifyDuration(String.valueOf(auth.getPrincipal()), id, req);
    }

    @PostMapping("/requests/{id}/revoke")
    public TempPermissionRequestDto revoke(
            Authentication auth,
            @PathVariable long id,
            @RequestBody(required = false) RejectTempPermissionRequest req) {
        rbac.requirePermission("person.temp_grant");
        return tempPermService.revokeGrant(String.valueOf(auth.getPrincipal()), id, req != null ? req.reviewNote : "");
    }

    @PostMapping("/direct-grant")
    public TempPermissionRequestDto directGrant(
            Authentication auth,
            @RequestBody DirectGrantTempPermissionRequest req) {
        rbac.requirePermission("person.temp_grant");
        return tempPermService.directGrant(String.valueOf(auth.getPrincipal()), req);
    }

    private void requirePersonReadOrManage() {
        if (!rbac.hasPermission("person.manage") && !rbac.hasPermission("person.read")) {
            rbac.requirePermission("person.read");
        }
    }
}
