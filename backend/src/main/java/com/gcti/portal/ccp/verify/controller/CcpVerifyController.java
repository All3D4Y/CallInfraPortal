package com.gcti.portal.ccp.verify.controller;

import com.gcti.portal.ccp.verify.dto.CcpVerifyDtos.CcpVerifyDiffRequest;
import com.gcti.portal.ccp.verify.dto.CcpVerifyDtos.CcpVerifyDiffResponse;
import com.gcti.portal.ccp.verify.dto.CcpVerifyDtos.CcpVerifyRawResponse;
import com.gcti.portal.ccp.verify.service.CcpVerifyService;
import com.gcti.portal.service.AuditService;
import com.gcti.portal.service.AuthService;
import com.gcti.portal.service.AuthService.UserScope;
import com.gcti.portal.service.RbacAndPrefsService;
import java.nio.charset.StandardCharsets;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/ccp/verify")
@ConditionalOnProperty(name = "ccp.verify.enabled", havingValue = "true")
public class CcpVerifyController {

    private final CcpVerifyService verifyService;
    private final RbacAndPrefsService rbac;
    private final AuthService authService;
    private final AuditService auditService;

    public CcpVerifyController(
            CcpVerifyService verifyService,
            RbacAndPrefsService rbac,
            AuthService authService,
            AuditService auditService) {
        this.verifyService = verifyService;
        this.rbac = rbac;
        this.authService = authService;
        this.auditService = auditService;
    }

    @GetMapping("/raw")
    public CcpVerifyRawResponse raw(@RequestParam(required = false, defaultValue = "") String customer) {
        rbac.requirePermission("ccp");
        checkCustomerScope(customer);
        return verifyService.getRawSnapshot(customer);
    }

    @PostMapping("/diff")
    public CcpVerifyDiffResponse diff(@RequestBody CcpVerifyDiffRequest req) {
        rbac.requirePermission("ccp");
        if (req != null) checkCustomerScope(req.customerName);
        return verifyService.compareDiff(req);
    }

    @GetMapping("/export")
    public ResponseEntity<byte[]> exportReport(
            @RequestParam(required = false, defaultValue = "") String customer,
            @RequestParam(defaultValue = "csv") String format) {
        rbac.requirePermission("ccp");
        checkCustomerScope(customer);
        if ("json".equalsIgnoreCase(format)) {
            return ResponseEntity.ok()
                    .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"ccp_verify_report.json\"")
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(toJsonBytes(verifyService.getRawSnapshot(customer)));
        }
        String csv = verifyService.exportCsv(customer);
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"ccp_verify_report.csv\"")
                .contentType(MediaType.parseMediaType("text/csv; charset=UTF-8"))
                .body(csv.getBytes(StandardCharsets.UTF_8));
    }

    private void checkCustomerScope(String customer) {
        UserScope scope = authService.getUserScope(auditService.currentUsername());
        if (customer != null && !customer.trim().isEmpty() && !scope.canAccessCustomer(customer)) {
            throw new AccessDeniedException("해당 센터에 대한 검증 접근 권한이 없습니다: " + customer);
        }
    }

    private static byte[] toJsonBytes(Object obj) {
        try {
            return new com.fasterxml.jackson.databind.ObjectMapper()
                    .writerWithDefaultPrettyPrinter()
                    .writeValueAsBytes(obj);
        } catch (Exception ex) {
            return ("{}").getBytes(StandardCharsets.UTF_8);
        }
    }
}
