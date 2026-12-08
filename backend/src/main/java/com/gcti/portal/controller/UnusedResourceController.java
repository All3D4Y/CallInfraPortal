package com.gcti.portal.controller;

import com.gcti.portal.dto.UnusedResourceDtos.RecseeDbTestRequest;
import com.gcti.portal.dto.UnusedResourceDtos.RecseeDbTestResponse;
import com.gcti.portal.dto.UnusedResourceDtos.UnusedItemsResponse;
import com.gcti.portal.dto.UnusedResourceDtos.UnusedLookupMapRequest;
import com.gcti.portal.dto.UnusedResourceDtos.UnusedLookupMapResponse;
import com.gcti.portal.dto.UnusedResourceDtos.UnusedPolicyDto;
import com.gcti.portal.dto.UnusedResourceDtos.UnusedPreviewResponse;
import com.gcti.portal.dto.UnusedResourceDtos.UnusedPurgeDeletedRequest;
import com.gcti.portal.dto.UnusedResourceDtos.UnusedSyncRequest;
import com.gcti.portal.dto.UnusedResourceDtos.UnusedSyncStatusResponse;
import com.gcti.portal.service.AuditService;
import com.gcti.portal.service.AuthService;
import com.gcti.portal.service.AuthService.UserScope;
import com.gcti.portal.service.RbacAndPrefsService;
import com.gcti.portal.service.UnusedResourceService;
import java.util.Collections;
import java.util.Map;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/unused")
public class UnusedResourceController {

    private final UnusedResourceService unusedService;
    private final RbacAndPrefsService rbac;
    private final AuthService authService;
    private final AuditService auditService;

    public UnusedResourceController(
            UnusedResourceService unusedService,
            RbacAndPrefsService rbac,
            AuthService authService,
            AuditService auditService) {
        this.unusedService = unusedService;
        this.rbac = rbac;
        this.authService = authService;
        this.auditService = auditService;
    }

    @GetMapping("/policy")
    public UnusedPolicyDto getPolicy() {
        requireUnusedReadOrAdmin();
        return unusedService.getPolicy();
    }

    @PutMapping("/policy")
    public UnusedPolicyDto savePolicy(@RequestBody UnusedPolicyDto req) {
        rbac.requirePermission("admin.infra");
        return unusedService.savePolicy(req);
    }

    @PostMapping("/recsee-db/test")
    public RecseeDbTestResponse testRecseeDb(@RequestBody(required = false) RecseeDbTestRequest req) {
        rbac.requirePermission("admin.infra");
        return unusedService.testRecseeDbConnection(req);
    }

    @GetMapping("/status")
    public UnusedSyncStatusResponse getStatus() {
        requireUnusedMenuOrAdmin();
        return unusedService.getSyncStatus();
    }

    @PostMapping("/sync")
    public UnusedSyncStatusResponse triggerSync(@RequestBody(required = false) UnusedSyncRequest req) {
        requireUnusedMenuOrAdmin();
        String mode = req != null && req.mode != null ? req.mode.trim().toUpperCase() : "INCREMENTAL";
        String cust = req != null && req.customerName != null ? req.customerName.trim() : "";
        UserScope scope = authService.getUserScope(auditService.currentUsername());

        if ("FULL_BACKFILL".equals(mode)) {
            rbac.requirePermission("admin.infra");
        } else if (!scope.isUnrestricted()) {
            if (cust.isEmpty()) {
                if (scope.assignedCustomers == null || scope.assignedCustomers.isEmpty()) {
                    throw new AccessDeniedException("배정된 담당 센터가 없습니다.");
                }
                cust = scope.assignedCustomers.get(0);
            } else if (!scope.canAccessCustomer(cust)) {
                throw new AccessDeniedException("해당 센터에 대한 동기화 권한이 없습니다: " + cust);
            }
            mode = "CENTER_AP";
        } else if ("CENTER_AP".equals(mode) && cust.isEmpty()) {
            mode = "INCREMENTAL";
        }

        return unusedService.triggerAsyncSync(mode, cust, auditService.currentUsername());
    }

    @GetMapping("/preview")
    public UnusedPreviewResponse preview(@RequestParam(defaultValue = "5") int limit) {
        requireUnusedMenuOrAdmin();
        UserScope scope = authService.getUserScope(auditService.currentUsername());
        return unusedService.getPreview(scope, limit);
    }

    @GetMapping("/items")
    public UnusedItemsResponse listItems(
            @RequestParam(required = false, defaultValue = "ALL") String resourceType,
            @RequestParam(required = false, defaultValue = "") String customer,
            @RequestParam(required = false, defaultValue = "") String stageId,
            @RequestParam(required = false) Integer minIdleDays,
            @RequestParam(required = false, defaultValue = "") String search,
            @RequestParam(required = false, defaultValue = "false") boolean includeNew,
            @RequestParam(required = false, defaultValue = "1000") int limit) {
        requireUnusedMenuOrAdmin();
        UserScope scope = authService.getUserScope(auditService.currentUsername());
        return unusedService.listItems(scope, resourceType, customer, stageId, minIdleDays, search, includeNew, limit);
    }

    @PostMapping("/lookup-map")
    public UnusedLookupMapResponse lookupMap(@RequestBody(required = false) UnusedLookupMapRequest req) {
        rbac.requirePermission("unused.read");
        UserScope scope = authService.getUserScope(auditService.currentUsername());
        return unusedService.lookupMap(scope, req);
    }

    @PostMapping("/purge-deleted")
    public Map<String, Object> purgeDeleted(@RequestBody(required = false) UnusedPurgeDeletedRequest req) {
        if (!rbac.hasPermission("provision.write")
                && !rbac.hasPermission("person.manage")
                && !rbac.hasPermission("media.write")) {
            rbac.requirePermission("provision.write");
        }
        int removed = unusedService.purgeDeleted(req);
        return Collections.singletonMap("removed", removed);
    }

    private void requireUnusedReadOrAdmin() {
        if (!rbac.hasPermission("unused.read") && !rbac.hasPermission("admin.infra")) {
            rbac.requirePermission("unused.read");
        }
    }

    private void requireUnusedMenuOrAdmin() {
        if (rbac.hasPermission("admin.infra")) return;
        rbac.requirePermission("lookup");
        rbac.requirePermission("unused.read");
    }
}
