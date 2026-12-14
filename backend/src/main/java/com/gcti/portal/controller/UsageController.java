package com.gcti.portal.controller;

import com.gcti.portal.dto.UsageDtos.FeatureEventRequest;
import com.gcti.portal.dto.UsageDtos.HeartbeatRequest;
import com.gcti.portal.dto.UsageDtos.UsageSummaryResponse;
import com.gcti.portal.service.ActiveSessionService;
import com.gcti.portal.service.AuditService;
import com.gcti.portal.service.RbacAndPrefsService;
import com.gcti.portal.service.UsageAnalyticsService;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.Map;
import javax.servlet.http.HttpServletRequest;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class UsageController {

    private final UsageAnalyticsService usageService;
    private final AuditService auditService;
    private final RbacAndPrefsService rbac;
    private final ActiveSessionService activeSessionService;

    public UsageController(
            UsageAnalyticsService usageService,
            AuditService auditService,
            RbacAndPrefsService rbac,
            ActiveSessionService activeSessionService) {
        this.usageService = usageService;
        this.auditService = auditService;
        this.rbac = rbac;
        this.activeSessionService = activeSessionService;
    }

    @PostMapping("/api/usage/heartbeat")
    public Map<String, Object> recordHeartbeat(@RequestBody HeartbeatRequest req, HttpServletRequest request) {
        String user = auditService.currentUsername();
        if (req != null) {
            activeSessionService.recordHeartbeat(
                    user,
                    req.mode,
                    req.customerName,
                    req.streamOk,
                    ActiveSessionService.resolveClientIp(request),
                    request != null ? request.getHeader("User-Agent") : "");
        }
        boolean accepted = usageService.recordHeartbeat(user, req);
        return Collections.<String, Object>singletonMap("accepted", accepted);
    }

    @PostMapping("/api/usage/event")
    public Map<String, Object> recordEvent(@RequestBody FeatureEventRequest req) {
        String user = auditService.currentUsername();
        if (req != null) {
            activeSessionService.recordMenuOrFeature(
                    user,
                    req.category,
                    req.eventType,
                    req.targetKey,
                    req.customerName);
        }
        boolean accepted = usageService.recordEvent(user, req);
        return Collections.<String, Object>singletonMap("accepted", accepted);
    }

    @GetMapping("/api/admin/usage/summary")
    public UsageSummaryResponse getSummary(
            @RequestParam(required = false) String fromDate,
            @RequestParam(required = false) String toDate,
            @RequestParam(defaultValue = "STAFF") String roleScope,
            @RequestParam(required = false) String customer) {
        rbac.requirePermission("admin.infra");
        return usageService.getSummary(fromDate, toDate, roleScope, customer);
    }

    @GetMapping("/api/admin/usage/export")
    public ResponseEntity<byte[]> exportCsv(
            @RequestParam(required = false) String fromDate,
            @RequestParam(required = false) String toDate,
            @RequestParam(defaultValue = "STAFF") String roleScope,
            @RequestParam(required = false) String customer) {
        rbac.requirePermission("admin.infra");
        String csv = usageService.exportCsv(fromDate, toDate, roleScope, customer);
        String fname = "telops_usage_report_" + (fromDate != null ? fromDate : "recent") + ".csv";
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + fname + "\"")
                .contentType(MediaType.parseMediaType("text/csv; charset=UTF-8"))
                .body(csv.getBytes(StandardCharsets.UTF_8));
    }
}
