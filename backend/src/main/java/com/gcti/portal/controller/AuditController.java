package com.gcti.portal.controller;

import com.gcti.portal.dto.AuditDtos.AuditLogPageResponse;
import com.gcti.portal.dto.CommonDtos.AuditEventDto;
import com.gcti.portal.service.AuditService;
import com.gcti.portal.service.RbacAndPrefsService;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/audit-logs")
public class AuditController {

    private final AuditService auditService;
    private final RbacAndPrefsService rbac;

    public AuditController(AuditService auditService, RbacAndPrefsService rbac) {
        this.auditService = auditService;
        this.rbac = rbac;
    }

    @GetMapping
    public AuditLogPageResponse query(
            @RequestParam(required = false) String operator,
            @RequestParam(required = false) String action,
            @RequestParam(required = false) String target,
            @RequestParam(required = false) String customer,
            @RequestParam(required = false) String search,
            @RequestParam(required = false) String fromDate,
            @RequestParam(required = false) String toDate,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "50") int size) {
        rbac.requirePermission("audit");
        return auditService.queryLogs(operator, action, target, customer, search, fromDate, toDate, page, size);
    }

    @GetMapping("/export")
    public ResponseEntity<byte[]> exportCsv(
            @RequestParam(required = false) String operator,
            @RequestParam(required = false) String action,
            @RequestParam(required = false) String target,
            @RequestParam(required = false) String customer,
            @RequestParam(required = false) String search,
            @RequestParam(required = false) String fromDate,
            @RequestParam(required = false) String toDate) {
        rbac.requirePermission("audit");
        String csv = auditService.exportCsv(operator, action, target, customer, search, fromDate, toDate);
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"audit_logs.csv\"")
                .contentType(MediaType.parseMediaType("text/csv; charset=UTF-8"))
                .body(csv.getBytes(StandardCharsets.UTF_8));
    }

    @PostMapping("/events")
    public Map<String, Object> recordEvents(@RequestBody List<AuditEventDto> events) {
        auditService.recordEvents(events);
        return Collections.singletonMap("recorded", events != null ? events.size() : 0);
    }
}
