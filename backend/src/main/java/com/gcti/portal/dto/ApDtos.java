package com.gcti.portal.dto;

import java.util.ArrayList;
import java.util.List;

/**
 * DTOs for AP (LBUcess Omni) integration: settings, capability detection,
 * CTI management (/api/cti), agent user CRUD (/api/agents), and batch provisioning.
 */
public class ApDtos {

    public static class ApOverrideDto {
        public String customerName = "";
        public boolean enabled = true;
        public String overrideApUrl = "";
        public String username = "";
        public String password = "";
        public boolean clearPassword = false;
        public boolean hasPassword = false;
        public String notes = "";
    }

    public static class ApTestRequest {
        public String customerName;
        public String webUrl;
        public String apiBaseUrl;
        public String username;
        public String password;
        public String secondaryPassword;
        public Boolean autoRotatePassword;
        public Boolean trustSelfSigned;
    }

    public static class ApRegistryEntryDto {
        public String webUrl = "";
        public String displayUrl = "";
        public String apiBaseUrl = "";
        public String resolvedApiBaseUrl = "";
        public String label = "";
        public boolean enabled = true;
        public String username = "";
        public boolean hasPassword = false;
        public String notes = "";
        public List<String> centers = new ArrayList<>();
        public boolean shared = false;
        public boolean hasCustomAuth = false;
        public boolean hasRotatedPassword = false;
        public boolean explicitEntry = false;
    }

    public static class ApCenterOptionDto {
        public String name = "";
        public String location = "";
        public boolean inDialPlan = false;
        public String currentApUrl = "";
    }

    public static class ApRegistryResponse {
        public List<ApRegistryEntryDto> entries = new ArrayList<>();
        public List<ApCenterOptionDto> allCenters = new ArrayList<>();
        public int totalApCount;
        public int sharedApCount;
        public int mappedCenterCount;
        public int unmappedCenterCount;
        public int disabledApCount;
    }

    public static class ApRegistrySaveRequest {
        public String originalWebUrl = "";
        public String webUrl = "";
        public String apiBaseUrl = "";
        public String label = "";
        public boolean enabled = true;
        public String username = "";
        public String password = "";
        public boolean clearPassword = false;
        public String notes = "";
        public List<String> centers = new ArrayList<>();
        public boolean syncDialPlan = true;
    }

    public static class ApRegistryDeleteRequest {
        public String webUrl = "";
        public boolean clearDialPlanUrls = true;
    }

    public static class ApCapabilitiesDto {
        public boolean clientIpArray;
        public boolean clientIpRequired;
        public boolean dnRequired = true;
        public boolean dnDuplicateCheckUi;
        public boolean supportsWallboard = true;
        public boolean supportsDynamicOut;
        public boolean supportsCallNumber;
        public boolean supportsTenantList;
        public boolean supportsBrandList;
        public boolean supportsCreatorId;
        public boolean hasCtiPersonCheck = true;
        public boolean requiresIsActive;
        public boolean twoFaEnabled;
    }

    public static class ApTestResponse {
        public boolean ok;
        public String webUrl = "";
        public String apiBase = "";
        public String username = "";
        public boolean twoFaEnabled;
        public boolean passwordRotated;
        public ApCapabilitiesDto capabilities = new ApCapabilitiesDto();
        public int centerCount;
        public int orgCount;
        public int ctiCount;
        public int agentCount;
        public String summary = "";
        public String error = "";
        public double elapsedSeconds;
    }

    public static class ApOptionDto {
        public String id = "";
        public String name = "";
        public String extra = "";
        public String useYn = "Y";

        public ApOptionDto() {
        }

        public ApOptionDto(String id, String name, String extra, String useYn) {
            this.id = id != null ? id : "";
            this.name = name != null ? name : "";
            this.extra = extra != null ? extra : "";
            this.useYn = useYn != null ? useYn : "Y";
        }
    }

    public static class ApCtiDto {
        public String id = "";
        public String centerId = "";
        public String ctiId = "";
    }

    public static class ApAgentDto {
        public String id = "";
        public String agentId = "";
        public String agentNm = "";
        public String roleId = "";
        public String role = "";
        public String centerId = "";
        public String orgId = "";
        public String agentCtiId = "";
        public String agentDN = "";
        public String agentPg = "";
        public List<String> clientIpList = new ArrayList<>();
        public String clientIpRaw = "";
        public List<String> agentSkill = new ArrayList<>();
        public List<String> miniDashboardViewList = new ArrayList<>();
        public String isDynamicOut = "N";
        public List<String> callNumber = new ArrayList<>();
        public List<String> tenantCdList = new ArrayList<>();
        public List<String> brandCdList = new ArrayList<>();
        public Boolean isActive;
    }

    public static class ApContextResponse {
        public boolean ok;
        public boolean configured;
        public boolean enabled;
        public boolean supported;
        public String skipReason = "";
        public String customerName = "";
        public String webUrl = "";
        public String apiBase = "";
        public String authUsername = "";
        public boolean passwordRotated;
        public boolean twoFaEnabled;
        public ApCapabilitiesDto capabilities = new ApCapabilitiesDto();
        public List<ApOptionDto> centers = new ArrayList<>();
        public List<ApOptionDto> orgs = new ArrayList<>();
        public List<ApOptionDto> roles = new ArrayList<>();
        public List<ApOptionDto> wallboards = new ArrayList<>();
        public List<ApOptionDto> callNumbers = new ArrayList<>();
        public List<ApOptionDto> tenants = new ArrayList<>();
        public List<ApOptionDto> brands = new ArrayList<>();
        public List<ApCtiDto> existingCtis = new ArrayList<>();
        public List<ApAgentDto> existingAgents = new ArrayList<>();
        public String error = "";
        public double elapsedSeconds;
    }

    public static class ApAgentCreateItem {
        public String agentId = "";
        public String agentNm = "";
        public String roleId = "R0003";
        public String role = "agent";
        public String centerId = "";
        public String orgId = "";
        public String agentCtiId = "";
        public String agentDN = "";
        public String agentPg = "";
        public List<String> clientIps = new ArrayList<>();
        public List<String> agentSkill = new ArrayList<>();
        public List<String> miniDashboardViewList = new ArrayList<>();
        public String isDynamicOut = "N";
        public List<String> callNumber = new ArrayList<>();
        public List<String> tenantCdList = new ArrayList<>();
        public List<String> brandCdList = new ArrayList<>();
        public String email = "";
        public String agentEmpNo = "";
    }

    public static class ApBatchCreateRequest {
        public String customerName = "";
        public String overrideApUrl = "";
        public boolean registerMissingCti = true;
        public List<ApAgentCreateItem> items = new ArrayList<>();
    }

    public static class ApBatchResultItem {
        public String agentId = "";
        public String agentNm = "";
        public String agentCtiId = "";
        public boolean ok;
        public boolean skipped;
        public String message = "";
    }

    public static class ApBatchCreateResponse {
        public boolean ok;
        public String customerName = "";
        public String apiBase = "";
        public int ctiCreatedCount;
        public int ctiSkippedCount;
        public int ctiFailedCount;
        public int createdCount;
        public int skippedCount;
        public int failedCount;
        public List<String> logs = new ArrayList<>();
        public List<ApBatchResultItem> results = new ArrayList<>();
        public double elapsedSeconds;
    }

    public static class ApAgentDeleteTarget {
        public String agentId = "";
        public String centerId = "";
        public String agentCtiId = "";
    }

    public static class ApBatchDeleteRequest {
        public String customerName = "";
        public String overrideApUrl = "";
        public List<String> agentIds = new ArrayList<>();
        public List<ApCtiDto> ctiTargets = new ArrayList<>();
    }

    public static class ApBatchDeleteResponse {
        public boolean ok;
        public int deletedCount;
        public int skippedCount;
        public int failedCount;
        public int ctiDeletedCount;
        public List<String> logs = new ArrayList<>();
        public double elapsedSeconds;
    }

    public static class ApAgentUpdateItem {
        public String agentId = "";
        public String agentNm;
        public String roleId;
        public String role;
        public String centerId;
        public String orgId;
        public String agentCtiId;
        public String agentDN;
        public String agentPg;
        public List<String> clientIps;
        public List<String> agentSkill;
        public List<String> miniDashboardViewList;
        public String isDynamicOut;
        public List<String> callNumber;
        public List<String> tenantCdList;
        public List<String> brandCdList;
        public Boolean registerMissingCti;
    }

    public static class ApBatchUpdateRequest {
        public String customerName = "";
        public List<ApAgentUpdateItem> items = new ArrayList<>();
    }

    public static class ApResetPasswordRequest {
        public String customerName = "";
        public String agentId = "";
    }
}
