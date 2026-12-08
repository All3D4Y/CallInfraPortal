package com.gcti.portal.dto;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

public class DialPlanDtos {

    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class DialPlanDatabaseDto {
        public String version = "1.2.0";
        public String sourceFile = "";
        public String updatedAt = "";
        public List<DialPlanCenterDto> centers = new ArrayList<>();
        public List<PriTrunkRowDto> priTrunks = new ArrayList<>();
        public List<EntityMasterRowDto> entities = new ArrayList<>();
        public List<IpIvrChannelRowDto> ipIvrChannels = new ArrayList<>();
        public List<GpaBoardRowDto> gpaBoards = new ArrayList<>();
        public List<DvgPromptRowDto> dvgPrompts = new ArrayList<>();
        public List<PbxHardwareRowDto> pbxHardware = new ArrayList<>();
        public List<MdfBlockRowDto> mdfBlocks = new ArrayList<>();
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class DialPlanCenterDto {
        public String id = "";
        public String status = "active";
        public String location = "";
        public String project = "";
        public String cmCustomerName = "";
        public String sourceSheet = "Dial-Plan";
        public boolean useVQueue = false;
        public boolean useIvr = false;
        public String apUrl = "";
        public String profileExt = "";
        public String profileLogin = "";
        public String closedAt = "";
        public String notes = "";
        public String updatedBy = "";
        public String updatedAt = "";
        public List<DialPlanLineDto> lines = new ArrayList<>();
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class DialPlanLineDto {
        public String subTask = "";
        public String mainNumber = "";
        public String carrier = "";
        public String ownerName = "";
        public String incomingNumber = "";
        public String inboundRsi = "";
        public String ivrPdsChannel = "";
        public String ivrFwPilot = "";
        public String agentTransferRsi = "";
        public String agentPilot = "";
        public String agentQueue = "";
        public String agentPg = "";
        public String phoneExt = "";
        public String loginId = "";
        public String callType = "";
        public String entityNo = "";
        public String trunkGroupNo = "";
        public String testIvrDn = "";
        public String note = "";
        public String legacyIvrRsi = "";
        public String legacyIvrPilot = "";
        public String legacyIvrQueue = "";
        public String legacyIvrPg = "";
        public String legacyRsiNote = "";
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class PriTrunkRowDto {
        public String boardSlot = "";
        public String logical = "";
        public String tgNew = "";
        public String status = "";
        public String centerName = "";
        public String trunkGroupName = "";
        public String didRange = "";
        public String carrier = "";
        public String didDod = "";
        public String subscriberNo = "";
        public String relayNo = "";
        public String openedDate = "";
        public String note = "";
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class EntityMasterRowDto {
        public String entityNo = "";
        public String entityName = "";
        public String discNum = "";
        public String note = "";
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class IpIvrChannelRowDto {
        public String deviceName = "";
        public String ivrDn = "";
        public String channelCount = "";
        public String centerName = "";
        public String note = "";
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class GpaBoardRowDto {
        public String boardLocation = "";
        public String remainingTime = "";
        public String note = "";
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class DvgPromptRowDto {
        public String band = "";
        public String category = "";
        public String subCategory = "";
        public String content = "";
        public String dvgNo = "";
        public String durationSec = "";
        public String board = "";
        public String note = "";
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class PbxHardwareRowDto {
        public String pbxSet = "";
        public String boardSlot = "";
        public String boardName = "";
        public String ipAddress = "";
        public String macAddress = "";
        public String note = "";
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class MdfBlockRowDto {
        public String section = "";
        public int rowIndex = 0;
        public List<String> cells = new ArrayList<>();
    }

    public static class EmptyNumberReportDto {
        public List<String> freeEntityNumbers = new ArrayList<>();
        public List<String> freeCenter6xxPrefixes = new ArrayList<>();
        public List<String> freeIvrDns = new ArrayList<>();
        public Map<String, List<String>> freeDvgByBand = new LinkedHashMap<>();
    }

    public static class DialPlanBackupMetaDto {
        public Long id;
        public String backupName;
        public String reason;
        public String memo = "";
        public long sizeBytes;
        public String createdBy;
        public String createdAt;
    }

    public static class CreateDialPlanBackupRequest {
        public String memo = "";
    }

    public static class DialPlanCenterDiffDto {
        public String centerId = "";
        public String project = "";
        public String changeType = "UNCHANGED";
        public int backupLines;
        public int liveLines;
        public String backupStatus = "";
        public String liveStatus = "";
    }

    public static class DialPlanBackupPreviewResponse {
        public DialPlanBackupMetaDto meta;
        public DialPlanDatabaseDto database;
        public List<DialPlanCenterDiffDto> centerDiffs = new ArrayList<>();
        public int backupCenterCount;
        public int backupLineCount;
        public int liveCenterCount;
        public int liveLineCount;
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class OxePresetDto {
        public String label = "";
        public String entityNo = "";
        public String entityName = "";
        public String agentPg = "";
        public String sampleExt = "";
        public String sampleLoginId = "";
        public String source = "";
        public String dnRange = "";
        public String ctiRange = "";
        public String note = "";
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class CustomerDto {
        public String name = "";
        public String floor = "";
        public List<String> agentLogin = new ArrayList<>();
        public List<String> acdPosition = new ArrayList<>();
        public List<String> agentDn = new ArrayList<>();
        public List<String> place = new ArrayList<>();
        public List<String> rsi = new ArrayList<>();
        public Boolean useVQueue = false;
        public Boolean useIvr = false;
        public String note = "";
        public String apUrl = "";
        public List<OxePresetDto> oxePresets = new ArrayList<>();

        public CustomerDto copyWithApUrl(String resolvedApUrl) {
            CustomerDto c = new CustomerDto();
            c.name = this.name;
            c.floor = this.floor;
            c.agentLogin = this.agentLogin;
            c.acdPosition = this.acdPosition;
            c.agentDn = this.agentDn;
            c.place = this.place;
            c.rsi = this.rsi;
            c.useVQueue = this.useVQueue;
            c.useIvr = this.useIvr;
            c.note = this.note;
            c.apUrl = resolvedApUrl != null ? resolvedApUrl : "";
            c.oxePresets = this.oxePresets;
            return c;
        }
    }

    public static class CreateCenterPopupRequest {
        public CustomerDto customer;
        public boolean createConfigFolders = true;
    }

    public static class CreateCenterPopupResponse {
        public boolean ok = true;
        public DialPlanCenterDto center;
        public CustomerDto customer;
        public CenterDtos.CmCenterCreateResponse cmResult;
        public String message;
    }

    public static class DeleteCenterResponse {
        public boolean ok = true;
        public String centerId;
        public String project;
        public CenterDtos.CmCenterDeleteResponse cmResult;
        public String message;
    }

    public static class ImportDialPlanResponse {
        public boolean ok = true;
        public String summary;
        public DialPlanDatabaseDto database;
    }
}
