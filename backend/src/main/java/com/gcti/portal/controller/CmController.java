package com.gcti.portal.controller;

import com.gcti.portal.dto.AgentGroupDtos.AgentGroupAssignRequest;
import com.gcti.portal.dto.AgentGroupDtos.AgentGroupAssignResponse;
import com.gcti.portal.dto.AgentGroupDtos.AgentGroupWorkspaceRequest;
import com.gcti.portal.dto.AgentGroupDtos.AgentGroupWorkspaceResponse;
import com.gcti.portal.dto.BatchDtos.BatchActionResponse;
import com.gcti.portal.dto.BatchDtos.BatchCheckResponse;
import com.gcti.portal.dto.BatchDtos.BatchRequest;
import com.gcti.portal.dto.CenterDtos.CenterRequest;
import com.gcti.portal.dto.CenterDtos.CmCenterApplyResponse;
import com.gcti.portal.dto.CenterDtos.CmCenterCheckResponse;
import com.gcti.portal.dto.CenterDtos.CmCenterCreateResponse;
import com.gcti.portal.dto.CenterDtos.CmCenterDeleteResponse;
import com.gcti.portal.dto.CenterDtos.CmCenterStatusResponse;
import com.gcti.portal.dto.CommonDtos.ConnectRequest;
import com.gcti.portal.dto.CommonDtos.ConnectResponse;
import com.gcti.portal.dto.CommonDtos.HealthResponse;
import com.gcti.portal.dto.PersonDtos.PersonCheckRequest;
import com.gcti.portal.dto.PersonDtos.PersonCheckSummary;
import com.gcti.portal.dto.PersonDtos.PersonCreateRequest;
import com.gcti.portal.dto.PersonDtos.PersonCreateSummary;
import com.gcti.portal.dto.PersonDtos.PersonCustomerRequest;
import com.gcti.portal.dto.PersonDtos.PersonDeleteSummary;
import com.gcti.portal.dto.PersonDtos.PersonLoginPoolResponse;
import com.gcti.portal.dto.PersonDtos.PersonManageActionRequest;
import com.gcti.portal.dto.PersonDtos.PersonManageListResponse;
import com.gcti.portal.dto.PersonDtos.PersonUpdateSummary;
import com.gcti.portal.dto.Phase3Dtos.CenterAuditRequest;
import com.gcti.portal.dto.Phase3Dtos.CenterAuditResponse;
import com.gcti.portal.dto.Phase3Dtos.LookupSearchRequest;
import com.gcti.portal.dto.Phase3Dtos.LookupSearchResponse;
import com.gcti.portal.dto.Phase3Dtos.SnapshotCaptureRequest;
import com.gcti.portal.dto.Phase3Dtos.SnapshotCaptureResponse;
import com.gcti.portal.dto.Phase3Dtos.SnapshotDeleteRequest;
import com.gcti.portal.dto.Phase3Dtos.SnapshotDeleteResponse;
import com.gcti.portal.dto.Phase3Dtos.SnapshotDiffRequest;
import com.gcti.portal.dto.Phase3Dtos.SnapshotDiffResponse;
import com.gcti.portal.dto.Phase3Dtos.SnapshotListResponse;
import com.gcti.portal.dto.Phase3Dtos.SnapshotMetaDto;
import com.gcti.portal.dto.Phase3Dtos.SnapshotRenameRequest;
import com.gcti.portal.dto.Phase3Dtos.SnapshotRestoreRequest;
import com.gcti.portal.dto.Phase3Dtos.SnapshotRestoreResponse;
import com.gcti.portal.dto.TempPermissionDtos.TempPermissionRequestDto;
import com.gcti.portal.psdk.GenesysSessionManager;
import com.gcti.portal.service.AgentGroupProvisionService;
import com.gcti.portal.service.AuditService;
import com.gcti.portal.service.BatchProvisionService;
import com.gcti.portal.service.CenterProvisionService;
import com.gcti.portal.ccp.config.CcpProperties;
import com.gcti.portal.ccp.service.GenesysStatManager;
import com.gcti.portal.service.LookupService;
import com.gcti.portal.service.PersonProvisionService;
import com.gcti.portal.service.RbacAndPrefsService;
import com.gcti.portal.service.SnapshotService;
import com.gcti.portal.service.TempPermissionService;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api")
public class CmController {

    private final GenesysSessionManager sessionManager;
    private final GenesysStatManager statManager;
    private final CcpProperties ccpProps;
    private final BatchProvisionService batchService;
    private final CenterProvisionService centerService;
    private final PersonProvisionService personService;
    private final AgentGroupProvisionService agentGroupService;
    private final LookupService lookupService;
    private final SnapshotService snapshotService;
    private final AuditService auditService;
    private final RbacAndPrefsService rbac;
    private final TempPermissionService tempPermService;

    public CmController(
            GenesysSessionManager sessionManager,
            GenesysStatManager statManager,
            CcpProperties ccpProps,
            BatchProvisionService batchService,
            CenterProvisionService centerService,
            PersonProvisionService personService,
            AgentGroupProvisionService agentGroupService,
            LookupService lookupService,
            SnapshotService snapshotService,
            AuditService auditService,
            RbacAndPrefsService rbac,
            TempPermissionService tempPermService) {
        this.sessionManager = sessionManager;
        this.statManager = statManager;
        this.ccpProps = ccpProps;
        this.batchService = batchService;
        this.centerService = centerService;
        this.personService = personService;
        this.agentGroupService = agentGroupService;
        this.lookupService = lookupService;
        this.snapshotService = snapshotService;
        this.auditService = auditService;
        this.rbac = rbac;
        this.tempPermService = tempPermService;
    }

    @GetMapping("/health")
    public HealthResponse health() {
        HealthResponse h = sessionManager.getHealth();
        h.statServer = statManager.getHealth();
        h.ccpVerifyEnabled = ccpProps.getVerify().isEnabled();
        return h;
    }

    @PostMapping("/connect")
    public ConnectResponse connect(@RequestBody(required = false) ConnectRequest req) throws Exception {
        rbac.requirePermission("admin.infra");
        ConnectResponse resp = sessionManager.connect(req);
        auditService.recordSimple("CONNECT", "Config", "ConfServer", resp.activeEndpoint, "", "", resp.message);
        return resp;
    }

    @PostMapping("/disconnect")
    public HealthResponse disconnect() {
        rbac.requirePermission("admin.infra");
        sessionManager.disconnect();
        auditService.recordSimple("DISCONNECT", "Config", "ConfServer", "", "", "", "Config Server 연결 해제");
        return sessionManager.getHealth();
    }

    @PostMapping("/check")
    public BatchCheckResponse check(@RequestBody BatchRequest req) throws Exception {
        rbac.requirePermission("provision.read");
        return batchService.check(req);
    }

    @PostMapping("/create")
    public BatchActionResponse create(@RequestBody BatchRequest req) throws Exception {
        rbac.requirePermission("provision.write");
        return batchService.create(req);
    }

    @PostMapping("/delete")
    public BatchActionResponse delete(@RequestBody BatchRequest req) throws Exception {
        rbac.requirePermission("provision.write");
        return batchService.delete(req);
    }

    @PostMapping("/center/check")
    public CmCenterCheckResponse checkCenter(@RequestBody CenterRequest req) throws Exception {
        rbac.requirePermission("provision.read");
        return centerService.checkCenter(req);
    }

    @PostMapping("/center/create")
    public CmCenterCreateResponse createCenter(@RequestBody CenterRequest req) throws Exception {
        rbac.requirePermission("provision.write");
        return centerService.createCenter(req);
    }

    @PostMapping("/center/status")
    public CmCenterStatusResponse centerStatus(@RequestBody CenterRequest req) throws Exception {
        rbac.requirePermission("provision.read");
        return centerService.checkCenterOptions(req != null ? req.centerName : "");
    }

    @PostMapping("/center/apply")
    public CmCenterApplyResponse applyCenterOptions(@RequestBody CenterRequest req) throws Exception {
        rbac.requirePermission("provision.write");
        return centerService.applyCenterOptions(req);
    }

    @PostMapping("/center/delete")
    public CmCenterDeleteResponse deleteCenter(@RequestBody CenterRequest req) throws Exception {
        rbac.requirePermission("provision.write");
        return centerService.deleteCenterArtifacts(req);
    }

    @PostMapping("/person/logins")
    public PersonLoginPoolResponse fetchLogins(@RequestBody PersonCustomerRequest req) throws Exception {
        rbac.requirePermission("person.manage");
        return personService.fetchAvailableLogins(req != null ? req.customerName : "");
    }

    @PostMapping("/person/check")
    public PersonCheckSummary checkPersons(@RequestBody PersonCheckRequest req) throws Exception {
        rbac.requirePermission("person.manage");
        return personService.checkPersons(req);
    }

    @PostMapping("/person/create")
    public PersonCreateSummary createPersons(@RequestBody PersonCreateRequest req) throws Exception {
        rbac.requirePermission("person.manage");
        return personService.createPersons(req);
    }

    @PostMapping("/person/list")
    public PersonManageListResponse listPersons(@RequestBody PersonCustomerRequest req) throws Exception {
        if (!rbac.hasPermission("person.manage") && !rbac.hasPermission("person.read")) {
            rbac.requirePermission("person.read");
        }
        return personService.listPersonsInFolder(req != null ? req.customerName : "");
    }

    @PostMapping("/person/update")
    public PersonUpdateSummary updatePersons(@RequestBody PersonManageActionRequest req) throws Exception {
        if (rbac.hasPermission("person.manage")) {
            return personService.updatePersons(req, false, null);
        }
        if (!rbac.hasPermission("person.read")) {
            rbac.requirePermission("person.manage");
        }
        String customerName = req != null ? req.customerName : "";
        TempPermissionRequestDto activeGrant =
                tempPermService.findActiveGrant(auditService.currentUsername(), customerName);
        if (activeGrant == null) {
            throw new AccessDeniedException("Person 수정 권한이 없습니다. 관리자에게 임시 수정 권한을 요청해 주세요.");
        }
        return personService.updatePersons(req, true, activeGrant);
    }

    @PostMapping("/person/delete")
    public PersonDeleteSummary deletePersons(@RequestBody PersonManageActionRequest req) throws Exception {
        rbac.requirePermission("person.manage");
        return personService.deletePersons(req);
    }

    @PostMapping("/agent-groups/workspace")
    public AgentGroupWorkspaceResponse agentGroupWorkspace(@RequestBody AgentGroupWorkspaceRequest req) throws Exception {
        rbac.requirePermission("agentgroup.manage");
        return agentGroupService.getWorkspace(req);
    }

    @PostMapping("/agent-groups/assign")
    public AgentGroupAssignResponse assignAgentGroupMembers(@RequestBody AgentGroupAssignRequest req) throws Exception {
        rbac.requirePermission("agentgroup.manage");
        return agentGroupService.assignMembers(req);
    }

    @PostMapping("/lookup/search")
    public LookupSearchResponse lookupSearch(@RequestBody(required = false) LookupSearchRequest req) throws Exception {
        rbac.requirePermission("lookup");
        return lookupService.search(req != null ? req : new LookupSearchRequest());
    }

    @PostMapping("/audit/center")
    public CenterAuditResponse auditCenter(@RequestBody(required = false) CenterAuditRequest req) throws Exception {
        rbac.requirePermission("lookup");
        return lookupService.auditCenter(req != null ? req : new CenterAuditRequest());
    }

    @GetMapping("/snapshots")
    public SnapshotListResponse listSnapshots() {
        rbac.requirePermission("snapshots.read");
        return snapshotService.listSnapshots();
    }

    @PostMapping("/snapshots/capture")
    public SnapshotCaptureResponse captureSnapshot(@RequestBody(required = false) SnapshotCaptureRequest req) throws Exception {
        rbac.requirePermission("snapshots.restore");
        return snapshotService.capture(req != null ? req : new SnapshotCaptureRequest());
    }

    @PostMapping("/snapshots/delete")
    public SnapshotDeleteResponse deleteSnapshot(@RequestBody SnapshotDeleteRequest req) {
        rbac.requirePermission("snapshots.restore");
        return snapshotService.delete(req);
    }

    @PutMapping("/snapshots/rename")
    public SnapshotMetaDto renameSnapshot(@RequestBody SnapshotRenameRequest req) {
        rbac.requirePermission("snapshots.restore");
        return snapshotService.rename(req);
    }

    @PostMapping("/snapshots/diff")
    public SnapshotDiffResponse diffSnapshot(@RequestBody SnapshotDiffRequest req) throws Exception {
        rbac.requirePermission("snapshots.read");
        return snapshotService.diff(req);
    }

    @PostMapping("/snapshots/restore")
    public SnapshotRestoreResponse restoreSnapshot(@RequestBody SnapshotRestoreRequest req) throws Exception {
        rbac.requirePermission("snapshots.restore");
        return snapshotService.restore(req);
    }
}
