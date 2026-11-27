package com.gcti.portal.ccp.controller;

import com.gcti.portal.ccp.dto.CcpDtos.CcpCenterDetailDto;
import com.gcti.portal.ccp.dto.CcpDtos.CcpMappingOverrideDto;
import com.gcti.portal.ccp.dto.CcpDtos.CcpSummaryResponse;
import com.gcti.portal.ccp.dto.CcpDtos.CenterMappingDto;
import com.gcti.portal.ccp.service.CcpMetricsCache;
import com.gcti.portal.ccp.service.CcpSubscriptionService;
import com.gcti.portal.ccp.service.CcpTopologyService;
import com.gcti.portal.ccp.service.GenesysStatManager;
import com.gcti.portal.dto.CommonDtos.StatServerHealthDto;
import com.gcti.portal.service.AuditService;
import com.gcti.portal.service.AuthService;
import com.gcti.portal.service.AuthService.UserScope;
import com.gcti.portal.service.RbacAndPrefsService;
import java.util.List;
import java.util.Map;
import org.springframework.http.MediaType;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

@RestController
@RequestMapping("/api/ccp")
public class CcpController {

    private final RbacAndPrefsService rbac;
    private final AuthService authService;
    private final AuditService auditService;
    private final GenesysStatManager statManager;
    private final CcpTopologyService topologyService;
    private final CcpMetricsCache metricsCache;
    private final CcpSubscriptionService subscriptionService;

    public CcpController(
            RbacAndPrefsService rbac,
            AuthService authService,
            AuditService auditService,
            GenesysStatManager statManager,
            CcpTopologyService topologyService,
            CcpMetricsCache metricsCache,
            CcpSubscriptionService subscriptionService) {
        this.rbac = rbac;
        this.authService = authService;
        this.auditService = auditService;
        this.statManager = statManager;
        this.topologyService = topologyService;
        this.metricsCache = metricsCache;
        this.subscriptionService = subscriptionService;
    }

    @GetMapping("/summary")
    public CcpSummaryResponse summary() {
        requireCcpOrDashboardRead();
        UserScope scope = authService.getUserScope(auditService.currentUsername());
        return metricsCache.buildSummaryResponse(scope);
    }

    @GetMapping("/center/{customerName}")
    public CcpCenterDetailDto centerDetail(@PathVariable String customerName) {
        rbac.requirePermission("ccp");
        UserScope scope = authService.getUserScope(auditService.currentUsername());
        if (!scope.canAccessCustomer(customerName)) {
            throw new AccessDeniedException("해당 센터에 대한 모니터링 접근 권한이 없습니다: " + customerName);
        }
        subscriptionService.touchTier2Grace(customerName);
        return metricsCache.buildCenterDetail(
                customerName,
                subscriptionService.isTier2Active(customerName),
                subscriptionService.getTier2ViewerCount(customerName));
    }

    @GetMapping(value = "/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter stream(@RequestParam(required = false, defaultValue = "") String customer) {
        requireCcpOrDashboardRead();
        UserScope scope = authService.getUserScope(auditService.currentUsername());
        String cf = customer != null ? customer.trim() : "";
        if (!cf.isEmpty() && !scope.canAccessCustomer(cf)) {
            throw new AccessDeniedException("해당 센터에 대한 실시간 스트림 권한이 없습니다: " + cf);
        }
        return subscriptionService.registerStream(scope, cf);
    }

    @GetMapping("/topology")
    public List<CenterMappingDto> listTopology() {
        rbac.requirePermission("admin.infra");
        return topologyService.listMappings();
    }

    @PostMapping("/topology/refresh")
    public List<CenterMappingDto> refreshTopology() {
        rbac.requirePermission("admin.infra");
        subscriptionService.refreshTopologyAndSyncTier1();
        return topologyService.listMappings();
    }

    @PutMapping("/topology/override")
    public List<CenterMappingDto> saveTopologyOverride(@RequestBody CcpMappingOverrideDto req) {
        rbac.requirePermission("admin.infra");
        List<CenterMappingDto> updated = topologyService.saveOverride(req);
        subscriptionService.syncTier1Subscriptions(topologyService.getSnapshot());
        return updated;
    }

    @PostMapping("/statserver/connect")
    public StatServerHealthDto connectStatServer(@RequestBody(required = false) Map<String, Object> req) throws Exception {
        rbac.requirePermission("admin.infra");
        StatServerHealthDto h = statManager.connect(req);
        subscriptionService.refreshTopologyAndSyncTier1();
        auditService.recordSimple("CONNECT", "CCP", "StatServer", h.activeEndpoint, "", "", "Stat Server 연결/재연결");
        return h;
    }

    @PostMapping("/statserver/disconnect")
    public StatServerHealthDto disconnectStatServer() {
        rbac.requirePermission("admin.infra");
        statManager.disconnect();
        auditService.recordSimple("DISCONNECT", "CCP", "StatServer", "", "", "", "Stat Server 연결 해제");
        return statManager.getHealth();
    }

    private void requireCcpOrDashboardRead() {
        if (!rbac.hasPermission("ccp") && !rbac.hasPermission("dashboard")) {
            rbac.requirePermission("ccp");
        }
    }
}
