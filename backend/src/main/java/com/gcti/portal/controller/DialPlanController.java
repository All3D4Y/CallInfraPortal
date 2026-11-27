package com.gcti.portal.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.gcti.portal.dto.DialPlanDtos.CreateCenterPopupRequest;
import com.gcti.portal.dto.DialPlanDtos.CreateCenterPopupResponse;
import com.gcti.portal.dto.DialPlanDtos.DeleteCenterResponse;
import com.gcti.portal.dto.DialPlanDtos.DialPlanBackupMetaDto;
import com.gcti.portal.dto.DialPlanDtos.DialPlanCenterDto;
import com.gcti.portal.dto.DialPlanDtos.DialPlanDatabaseDto;
import com.gcti.portal.dto.DialPlanDtos.EmptyNumberReportDto;
import com.gcti.portal.dto.DialPlanDtos.ImportDialPlanResponse;
import com.gcti.portal.service.AuditService;
import com.gcti.portal.service.DialPlanService;
import com.gcti.portal.service.DialPlanWorkbookService;
import com.gcti.portal.service.RbacAndPrefsService;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.List;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api/dialplan")
public class DialPlanController {

    private final DialPlanService dialPlanService;
    private final DialPlanWorkbookService workbookService;
    private final AuditService auditService;
    private final RbacAndPrefsService rbac;
    private final ObjectMapper prettyMapper;

    public DialPlanController(
            DialPlanService dialPlanService,
            DialPlanWorkbookService workbookService,
            AuditService auditService,
            RbacAndPrefsService rbac) {
        this.dialPlanService = dialPlanService;
        this.workbookService = workbookService;
        this.auditService = auditService;
        this.rbac = rbac;
        this.prettyMapper = new ObjectMapper().enable(SerializationFeature.INDENT_OUTPUT);
    }

    @GetMapping
    public DialPlanDatabaseDto load() {
        rbac.requirePermission("dialplan.read");
        return dialPlanService.loadDatabase();
    }

    @PutMapping
    public DialPlanDatabaseDto saveAll(
            @RequestBody DialPlanDatabaseDto db,
            @RequestParam(defaultValue = "WEB_SAVE") String reason) {
        rbac.requirePermission("dialplan.write");
        return dialPlanService.saveDatabase(db, reason, true);
    }

    @PutMapping("/centers/{centerKey}")
    public DialPlanCenterDto saveCenter(
            @PathVariable String centerKey,
            @RequestBody DialPlanCenterDto payload) {
        rbac.requirePermission("dialplan.write");
        return dialPlanService.saveCenter(centerKey, payload);
    }

    @PostMapping("/centers/{centerKey}/toggle-status")
    public DialPlanCenterDto toggleStatus(@PathVariable String centerKey) {
        rbac.requirePermission("dialplan.write");
        return dialPlanService.toggleCenterStatus(centerKey);
    }

    @PostMapping("/centers/popup-create")
    public CreateCenterPopupResponse popupCreate(@RequestBody CreateCenterPopupRequest req) throws Exception {
        rbac.requirePermission("dialplan.write");
        return dialPlanService.createCenterFromPopup(req);
    }

    @DeleteMapping("/centers/{centerKey}")
    public DeleteCenterResponse deleteCenter(
            @PathVariable String centerKey,
            @RequestParam(defaultValue = "false") boolean deleteConfig) throws Exception {
        rbac.requirePermission("dialplan.write");
        return dialPlanService.deleteCenterFull(centerKey, deleteConfig);
    }

    @GetMapping("/empty-numbers")
    public EmptyNumberReportDto emptyNumbers() {
        rbac.requirePermission("dialplan.read");
        return dialPlanService.findEmptyNumbers();
    }

    @GetMapping("/backups")
    public List<DialPlanBackupMetaDto> backups() {
        rbac.requirePermission("dialplan.read");
        return dialPlanService.listBackups();
    }

    @PostMapping("/backups/{backupId}/restore")
    public DialPlanDatabaseDto restoreBackup(@PathVariable long backupId) {
        rbac.requirePermission("dialplan.write");
        return dialPlanService.restoreBackup(backupId);
    }

    @GetMapping("/export/xlsx")
    public ResponseEntity<byte[]> exportXlsx() throws Exception {
        rbac.requirePermission("dialplan.read");
        DialPlanDatabaseDto db = dialPlanService.loadDatabase();
        byte[] bytes = workbookService.exportXlsx(db);
        auditService.recordSimple("EXPORT", "DialPlan", "XLSX", "dialplan_export.xlsx", "", "",
                "선번장 통합 Excel 9시트 내보내기 (" + bytes.length + " B)");
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"dialplan_export.xlsx\"")
                .contentType(MediaType.parseMediaType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"))
                .body(bytes);
    }

    @GetMapping("/export/csv")
    public ResponseEntity<byte[]> exportCsv() {
        rbac.requirePermission("dialplan.read");
        DialPlanDatabaseDto db = dialPlanService.loadDatabase();
        byte[] bytes = workbookService.exportCsv(db);
        auditService.recordSimple("EXPORT", "DialPlan", "CSV", "dialplan_export.csv", "", "",
                "선번장 CSV 내보내기 (" + bytes.length + " B)");
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"dialplan_export.csv\"")
                .contentType(MediaType.parseMediaType("text/csv; charset=UTF-8"))
                .body(bytes);
    }

    @GetMapping("/export/json")
    public ResponseEntity<byte[]> exportJson() throws Exception {
        rbac.requirePermission("dialplan.read");
        DialPlanDatabaseDto db = dialPlanService.loadDatabase();
        byte[] bytes = prettyMapper.writeValueAsString(db).getBytes(StandardCharsets.UTF_8);
        auditService.recordSimple("EXPORT", "DialPlan", "JSON", "dialplan_db.json", "", "",
                "선번장 JSON 내보내기 (" + bytes.length + " B)");
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"dialplan_db.json\"")
                .contentType(MediaType.APPLICATION_JSON)
                .body(bytes);
    }

    @PostMapping("/import/xlsx")
    public ImportDialPlanResponse importXlsx(
            @RequestParam("file") MultipartFile file,
            @RequestParam(defaultValue = "true") boolean reconcileWithCm,
            @RequestParam(defaultValue = "true") boolean save) throws Exception {
        rbac.requirePermission("dialplan.write");
        if (file == null || file.isEmpty()) throw new IllegalArgumentException("업로드할 Excel 파일이 비어 있습니다.");
        ImportDialPlanResponse resp;
        try (InputStream in = file.getInputStream()) {
            resp = workbookService.importXlsx(in, file.getOriginalFilename(), reconcileWithCm);
        }
        if (save && resp.database != null) {
            resp.database = dialPlanService.saveDatabase(resp.database, "IMPORT_XLSX", false);
            auditService.recordSimple("IMPORT", "DialPlan", "XLSX", file.getOriginalFilename(), "", "", resp.summary);
        }
        return resp;
    }

    @PostMapping("/import/csv")
    public ImportDialPlanResponse importCsv(
            @RequestParam("file") MultipartFile file,
            @RequestParam(defaultValue = "true") boolean save) throws Exception {
        rbac.requirePermission("dialplan.write");
        if (file == null || file.isEmpty()) throw new IllegalArgumentException("업로드할 CSV 파일이 비어 있습니다.");
        ImportDialPlanResponse resp;
        try (InputStream in = file.getInputStream()) {
            resp = workbookService.importCsv(in, file.getOriginalFilename());
        }
        if (save && resp.database != null) {
            DialPlanDatabaseDto current = dialPlanService.loadDatabase();
            if (current.priTrunks != null && (resp.database.priTrunks == null || resp.database.priTrunks.isEmpty())) {
                resp.database.priTrunks = current.priTrunks;
                resp.database.entities = current.entities;
                resp.database.ipIvrChannels = current.ipIvrChannels;
                resp.database.gpaBoards = current.gpaBoards;
                resp.database.dvgPrompts = current.dvgPrompts;
                resp.database.pbxHardware = current.pbxHardware;
                resp.database.mdfBlocks = current.mdfBlocks;
            }
            resp.database = dialPlanService.saveDatabase(resp.database, "IMPORT_CSV", false);
            auditService.recordSimple("IMPORT", "DialPlan", "CSV", file.getOriginalFilename(), "", "", resp.summary);
        }
        return resp;
    }

    @PostMapping("/import/json")
    public ImportDialPlanResponse importJson(
            @RequestParam("file") MultipartFile file,
            @RequestParam(defaultValue = "true") boolean save) throws Exception {
        rbac.requirePermission("dialplan.write");
        if (file == null || file.isEmpty()) throw new IllegalArgumentException("업로드할 JSON 파일이 비어 있습니다.");
        ImportDialPlanResponse resp;
        try (InputStream in = file.getInputStream()) {
            resp = workbookService.importJson(in, file.getOriginalFilename());
        }
        if (save && resp.database != null) {
            resp.database = dialPlanService.saveDatabase(resp.database, "IMPORT_JSON", false);
            auditService.recordSimple("IMPORT", "DialPlan", "JSON", file.getOriginalFilename(), "", "", resp.summary);
        }
        return resp;
    }
}
