package com.gcti.portal.controller;

import com.gcti.portal.dto.MediaDtos.MediaBatchActionResponse;
import com.gcti.portal.dto.MediaDtos.MediaLinksResponse;
import com.gcti.portal.dto.MediaDtos.MediaTestResponse;
import com.gcti.portal.dto.MediaDtos.RecseeCreateRequest;
import com.gcti.portal.dto.MediaDtos.RecseeDeleteRequest;
import com.gcti.portal.dto.MediaDtos.RecseeModifyRequest;
import com.gcti.portal.dto.MediaDtos.RecseeOverlapRequest;
import com.gcti.portal.dto.MediaDtos.RecseeOverlapResponse;
import com.gcti.portal.dto.MediaDtos.RecseeOverviewResponse;
import com.gcti.portal.dto.MediaDtos.RecseeTestRequest;
import com.gcti.portal.dto.MediaDtos.SttAccountCreateRequest;
import com.gcti.portal.dto.MediaDtos.SttAccountDeleteRequest;
import com.gcti.portal.dto.MediaDtos.SttAccountModifyRequest;
import com.gcti.portal.dto.MediaDtos.SttChannelCreateRequest;
import com.gcti.portal.dto.MediaDtos.SttChannelDeleteRequest;
import com.gcti.portal.dto.MediaDtos.SttChannelModifyRequest;
import com.gcti.portal.dto.MediaDtos.SttOverviewResponse;
import com.gcti.portal.dto.MediaDtos.SttTestRequest;
import com.gcti.portal.dto.MediaDtos.UnifiedDeleteExecuteRequest;
import com.gcti.portal.dto.MediaDtos.UnifiedDeleteExecuteResponse;
import com.gcti.portal.dto.MediaDtos.UnifiedDeleteScanRequest;
import com.gcti.portal.dto.MediaDtos.UnifiedDeleteScanResponse;
import com.gcti.portal.service.RbacAndPrefsService;
import com.gcti.portal.service.RecseeService;
import com.gcti.portal.service.UnifiedProvisionService;
import com.gcti.portal.service.VoistoreSttService;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api")
public class MediaProvisionController {

    private final RecseeService recseeService;
    private final VoistoreSttService sttService;
    private final UnifiedProvisionService unifiedService;
    private final RbacAndPrefsService rbac;

    public MediaProvisionController(
            RecseeService recseeService,
            VoistoreSttService sttService,
            UnifiedProvisionService unifiedService,
            RbacAndPrefsService rbac) {
        this.recseeService = recseeService;
        this.sttService = sttService;
        this.unifiedService = unifiedService;
        this.rbac = rbac;
    }

    // ==================== Media Quick Links ====================

    @GetMapping("/media/links")
    public MediaLinksResponse mediaLinks() {
        rbac.requirePermission("media.read");
        MediaLinksResponse resp = new MediaLinksResponse();
        resp.recseeUrl = recseeService.loadConfig().baseUrl;
        resp.tovPlusUrl = sttService.loadConfig().baseUrl;
        return resp;
    }

    // ==================== Recsee ====================

    @PostMapping("/media/recsee/test")
    public MediaTestResponse testRecsee(@RequestBody(required = false) RecseeTestRequest req) {
        rbac.requirePermission("admin.infra");
        return recseeService.testConnection(req);
    }

    @GetMapping("/media/recsee/overview")
    public RecseeOverviewResponse recseeOverview() {
        rbac.requirePermission("media.read");
        return recseeService.getOverview();
    }

    @PostMapping("/media/recsee/channels/overlap")
    public RecseeOverlapResponse recseeOverlap(@RequestBody RecseeOverlapRequest req) {
        rbac.requirePermission("media.read");
        return recseeService.checkOverlap(req);
    }

    @PostMapping("/media/recsee/channels")
    public MediaBatchActionResponse createRecseeChannels(@RequestBody RecseeCreateRequest req) {
        rbac.requirePermission("media.write");
        return recseeService.createChannels(req);
    }

    @PutMapping("/media/recsee/channels")
    public MediaBatchActionResponse modifyRecseeChannel(@RequestBody RecseeModifyRequest req) {
        rbac.requirePermission("media.write");
        return recseeService.modifyChannel(req);
    }

    @PostMapping("/media/recsee/channels/delete")
    public MediaBatchActionResponse deleteRecseeChannels(@RequestBody RecseeDeleteRequest req) {
        rbac.requirePermission("media.write");
        return recseeService.deleteChannels(req);
    }

    // ==================== Voistore STT ====================

    @PostMapping("/media/stt/test")
    public MediaTestResponse testStt(@RequestBody(required = false) SttTestRequest req) {
        rbac.requirePermission("admin.infra");
        return sttService.testConnection(req);
    }

    @GetMapping("/media/stt/overview")
    public SttOverviewResponse sttOverview(@RequestParam(value = "recId", required = false) String recId) {
        rbac.requirePermission("media.read");
        return sttService.getOverview(recId);
    }

    @PostMapping("/media/stt/channels")
    public MediaBatchActionResponse createSttChannels(@RequestBody SttChannelCreateRequest req) {
        rbac.requirePermission("media.write");
        return sttService.createChannels(req);
    }

    @PutMapping("/media/stt/channels")
    public MediaBatchActionResponse modifySttChannel(@RequestBody SttChannelModifyRequest req) {
        rbac.requirePermission("media.write");
        return sttService.modifyChannel(req);
    }

    @PostMapping("/media/stt/channels/delete")
    public MediaBatchActionResponse deleteSttChannels(@RequestBody SttChannelDeleteRequest req) {
        rbac.requirePermission("media.write");
        return sttService.deleteChannels(req);
    }

    @PostMapping("/media/stt/accounts")
    public MediaBatchActionResponse createSttAccounts(@RequestBody SttAccountCreateRequest req) {
        rbac.requirePermission("media.write");
        return sttService.createAccounts(req);
    }

    @PutMapping("/media/stt/accounts")
    public MediaBatchActionResponse modifySttAccount(@RequestBody SttAccountModifyRequest req) {
        rbac.requirePermission("media.write");
        return sttService.modifyAccount(req);
    }

    @PostMapping("/media/stt/accounts/delete")
    public MediaBatchActionResponse deleteSttAccounts(@RequestBody SttAccountDeleteRequest req) {
        rbac.requirePermission("media.write");
        return sttService.deleteAccounts(req);
    }

    // ==================== Unified Flow ====================

    @PostMapping("/unified/delete-scan")
    public UnifiedDeleteScanResponse scanUnifiedDelete(@RequestBody UnifiedDeleteScanRequest req) {
        rbac.requirePermission("unified");
        return unifiedService.scanUnifiedDelete(req);
    }

    @PostMapping("/unified/delete-execute")
    public UnifiedDeleteExecuteResponse executeUnifiedDelete(@RequestBody UnifiedDeleteExecuteRequest req) {
        if (req != null && (req.doRecsee || req.doSttChannel || req.doSttAccount)) {
            rbac.requirePermission("media.write");
        }
        if (req != null && (req.doPerson || req.doApAgents || req.doApCtis)) {
            rbac.requirePermission("person.manage");
        }
        if (req != null && (req.doApAgents || req.doApCtis)) {
            rbac.requirePermission("ap.read");
        }
        if (req != null && (req.doGenesysConfig || req.doOxe)) {
            rbac.requirePermission("provision.write");
        }
        return unifiedService.executeUnifiedDelete(req);
    }
}
