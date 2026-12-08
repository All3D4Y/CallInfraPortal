package com.gcti.portal.controller;

import com.gcti.portal.dto.DialPlanDtos.CustomerDto;
import com.gcti.portal.psdk.CustomerCatalogService;
import com.gcti.portal.service.ApProvisionService;
import com.gcti.portal.service.AuditService;
import com.gcti.portal.service.AuthService;
import com.gcti.portal.service.AuthService.UserScope;
import com.gcti.portal.service.RbacAndPrefsService;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/customers")
public class CustomerController {

    private final CustomerCatalogService customerCatalog;
    private final AuthService authService;
    private final AuditService auditService;
    private final RbacAndPrefsService rbac;
    private final ApProvisionService apProvisionService;

    public CustomerController(
            CustomerCatalogService customerCatalog,
            AuthService authService,
            AuditService auditService,
            RbacAndPrefsService rbac,
            ApProvisionService apProvisionService) {
        this.customerCatalog = customerCatalog;
        this.authService = authService;
        this.auditService = auditService;
        this.rbac = rbac;
        this.apProvisionService = apProvisionService;
    }

    @GetMapping
    public List<CustomerDto> list() {
        List<CustomerDto> all = customerCatalog.loadAllDtos();
        UserScope scope = authService.getUserScope(auditService.currentUsername());
        Map<String, String> apUrlMap = apProvisionService.resolveBrowserApUrlsByCustomer();
        List<CustomerDto> out = new ArrayList<>();
        for (CustomerDto c : all) {
            if (c == null) continue;
            if (!scope.isUnrestricted() && !scope.canAccessCustomer(c.name)) {
                continue;
            }
            String key = c.name != null ? c.name.trim().toLowerCase(Locale.ROOT) : "";
            String apUrl = apUrlMap.getOrDefault(key, "");
            out.add(c.copyWithApUrl(apUrl));
        }
        return out;
    }

    @PostMapping
    public CustomerDto upsert(@RequestBody CustomerDto dto) {
        rbac.requirePermission("dialplan.write");
        CustomerDto saved = customerCatalog.upsertCustomer(dto);
        auditService.recordSimple("UPDATE", "Catalog", "Customer", saved.name, saved.name, "",
                "고객사 카탈로그 저장 (OXE 프리셋 " + (saved.oxePresets != null ? saved.oxePresets.size() : 0) + "건)");
        return saved;
    }

    @DeleteMapping("/{name}")
    public Map<String, Object> delete(@PathVariable String name) {
        rbac.requirePermission("dialplan.write");
        boolean deleted = customerCatalog.deleteByName(name);
        if (deleted) {
            auditService.recordSimple("DELETE", "Catalog", "Customer", name, name, "", "고객사 카탈로그 삭제");
        }
        return Collections.singletonMap("deleted", deleted);
    }
}
