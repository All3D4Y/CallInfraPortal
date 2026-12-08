package com.gcti.portal.dto;

import com.gcti.portal.dto.OxeExtendedDtos.OxeCheckItemDto;
import com.gcti.portal.dto.PersonDtos.PersonManageItemDto;
import com.gcti.portal.dto.PersonDtos.PersonManagePayloadItem;
import java.util.ArrayList;
import java.util.List;

public class MediaDtos {

    public static class RecseeTestRequest {
        public String baseUrl;
        public String username;
        public String password;
        public Boolean trustSelfSigned;
    }

    public static class SttTestRequest {
        public String baseUrl;
        public String username;
        public String password;
        public Boolean forceDuplicateLogin;
        public Boolean trustSelfSigned;
    }

    public static class MediaTestResponse {
        public boolean ok;
        public String baseUrl = "";
        public String username = "";
        public double elapsedSeconds;
        public String summary = "";
        public String error = "";
    }

    public static class MediaLinksResponse {
        public String recseeUrl = "";
        public String tovPlusUrl = "";
    }

    // ==================== Recsee ====================

    public static class RecseeSystemPairDto {
        public String mainCode = "";
        public String mainName = "";
        public int mainLicense;
        public int mainUsed;
        public int mainAvailable;
        public String dualCode = "";
        public String dualName = "";
        public int dualLicense;
        public int dualUsed;
        public int dualAvailable;
        public int minAvailable;
        public boolean recommended;
    }

    public static class RecseeChannelDto {
        public String chNum = "";
        public String sysCode = "";
        public String sysName = "";
        public String extNum = "";
        public String chIp = "";
        public String recYn = "Y";
        public String recType = "I";
        public String recKind = "T";
        public String screenYn = "N";
        public boolean isDual;
    }

    public static class RecseeChannelPairDto {
        public String extNum = "";
        public String chIp = "";
        public RecseeChannelDto main;
        public RecseeChannelDto dual;
        public boolean paired;
    }

    public static class RecseeOverviewResponse {
        public boolean configured;
        public boolean enabled;
        public String baseUrl = "";
        public double elapsedSeconds;
        public List<RecseeSystemPairDto> systems = new ArrayList<>();
        public List<RecseeChannelDto> channels = new ArrayList<>();
        public List<RecseeChannelPairDto> pairedChannels = new ArrayList<>();
        public int totalChannels;
        public String error = "";
    }

    public static class RecseeChannelItemInput {
        public String extNum;
        public String chIp;
    }

    public static class RecseeOverlapRequest {
        public String systemCode;
        public boolean includeDual = true;
        public List<RecseeChannelItemInput> items = new ArrayList<>();
    }

    public static class RecseeOverlapItemResult {
        public String extNum = "";
        public String chIp = "";
        public boolean ok;
        public String mainResult = "";
        public String dualResult = "";
        public String message = "";
    }

    public static class RecseeOverlapResponse {
        public boolean ok;
        public String systemCode = "";
        public String dualCode = "";
        public List<RecseeOverlapItemResult> items = new ArrayList<>();
    }

    public static class RecseeCreateRequest {
        public String systemCode;
        public boolean includeDual = true;
        public String recordingUse = "Y";
        public String recordingType = "I";
        public String recordingMethod = "T";
        public String screenYn = "N";
        public List<RecseeChannelItemInput> items = new ArrayList<>();
    }

    public static class RecseeModifyRequest {
        public String systemCode;
        public String oldSysCode;
        public String chNum;
        public String extNum;
        public String chIp;
        public String recYn = "Y";
        public String recType = "I";
        public String recKind = "T";
        public String screenYn = "N";
        public boolean syncDual = true;
    }

    public static class RecseeDeleteTarget {
        public String sysCode;
        public String sysName;
        public String chNum;
        public String extNum;
        public boolean includeDual = true;
    }

    public static class RecseeDeleteRequest {
        public List<RecseeDeleteTarget> items = new ArrayList<>();
    }

    // ==================== Voistore STT ====================

    public static class SttLicenseServerDto {
        public String serverId = "";
        public String serverAddr = "";
        public int normalCount;
        public int usedCount;
        public int availableCount;
    }

    public static class SttServerNodeDto {
        public String serverId = "";
        public String serverType = "";
        public String serverName = "";
        public String serverIp = "";
        public String serverPort = "";
    }

    public static class SttChannelDto {
        public String ext = "";
        public String recId = "";
        public int chNum;
        public String extIp = "";
        public String voIP = "";
        public String trigger = "";
        public String deviceName = "";
        public String sharedExt = "";
        public String serverName = "";
        public int status;
        public String createTime = "";
        public String modifyTime = "";
    }

    public static class SttGroupNodeDto {
        public String id = "";
        public String parentId = "";
        public String text = "";
        public String pathLabel = "";
        public int depth;
    }

    public static class SttAuthGroupDto {
        public String authType = "";
        public String authTypeName = "";
    }

    public static class SttAccountDto {
        public String userNum = "";
        public String userId = "";
        public String userName = "";
        public String ext = "";
        public String ctiId = "";
        public String userFax = "";
        public String groupNum = "";
        public String groupName = "";
        public String authType = "";
        public String authTypeName = "";
        public int status;
    }

    public static class SttOverviewResponse {
        public boolean configured;
        public boolean enabled;
        public String baseUrl = "";
        public String defaultRecId = "210101";
        public String defaultTrigger = "265";
        public String defaultExtIp = "0.0.0.0";
        public String defaultAuthType = "1000";
        public String defaultUserPw = "ucess1!";
        public double elapsedSeconds;
        public List<SttLicenseServerDto> licenses = new ArrayList<>();
        public List<SttServerNodeDto> servers = new ArrayList<>();
        public List<SttChannelDto> channels = new ArrayList<>();
        public int normalLimit = 100;
        public int availableCount;
        public List<Integer> freeSlots = new ArrayList<>();
        public List<SttGroupNodeDto> groups = new ArrayList<>();
        public List<SttAuthGroupDto> authGroups = new ArrayList<>();
        public List<SttAccountDto> accounts = new ArrayList<>();
        public String error = "";
    }

    public static class SttChannelItemInput {
        public String ext;
        public String voIP;
        public Integer chNum;
    }

    public static class SttChannelCreateRequest {
        public String recId;
        public String trigger;
        public String extIp;
        public List<SttChannelItemInput> items = new ArrayList<>();
    }

    public static class SttChannelModifyRequest {
        public String recId;
        public String ext;
        public Integer chNum;
        public String extIp;
        public String voIP;
        public String trigger;
        public String sharedExt;
        public String deviceName;
    }

    public static class SttChannelDeleteRequest {
        public String recId;
        public List<String> exts = new ArrayList<>();
    }

    public static class SttAccountItemInput {
        public String userName;
        public String userId;
        public String userPw;
        public String ext;
        public String ctiId;
        public String voIP;
        public String groupNum;
        public String authType;
    }

    public static class SttAccountCreateRequest {
        public String defaultGroupNum;
        public String defaultAuthType;
        public String defaultPassword;
        public List<SttAccountItemInput> items = new ArrayList<>();
    }

    public static class SttAccountModifyRequest {
        public String userNum;
        public String userName;
        public String userId;
        public String userPw;
        public String ext;
        public String ctiId;
        public String voIP;
        public String authType;
        public Integer status;
    }

    public static class SttAccountDeleteRequest {
        public List<String> userNums = new ArrayList<>();
    }

    // ==================== Shared Result DTOs ====================

    public static class MediaBatchResultItem {
        public String target = "";
        public String subTarget = "";
        public String status = "";
        public String detail = "";
    }

    public static class MediaBatchActionResponse {
        public boolean ok = true;
        public String action = "";
        public double elapsedSeconds;
        public int successCount;
        public int skippedCount;
        public int failedCount;
        public List<MediaBatchResultItem> results = new ArrayList<>();
        public List<String> logs = new ArrayList<>();
    }

    // ==================== Unified Provision / Reverse Delete ====================

    public static class UnifiedDeleteScanRequest {
        public String customerName;
        public String dnSpec;
        public String ctiSpec;
        public String employeeIdsRaw;
        public String userNamesRaw;
        public boolean includeOxeCheck = true;
    }

    public static class UnifiedConfigMatchSummary {
        public int agentDnCount;
        public int placeCount;
        public int agentLoginCount;
        public int acdPositionCount;
        public List<String> matchedDns = new ArrayList<>();
        public List<String> matchedCtis = new ArrayList<>();
        public boolean foldersOk = true;
        public String note = "";
    }

    public static class UnifiedDeleteScanResponse {
        public boolean ok = true;
        public String customer = "";
        public List<String> dnList = new ArrayList<>();
        public List<String> ctiList = new ArrayList<>();
        public double elapsedSeconds;
        public List<RecseeChannelDto> recseeChannels = new ArrayList<>();
        public List<SttChannelDto> sttChannels = new ArrayList<>();
        public List<SttAccountDto> sttAccounts = new ArrayList<>();
        public List<PersonManageItemDto> persons = new ArrayList<>();
        public UnifiedConfigMatchSummary genesysConfig = new UnifiedConfigMatchSummary();
        public boolean oxeSshEnabled;
        public List<OxeCheckItemDto> oxeItems = new ArrayList<>();
        public List<String> warnings = new ArrayList<>();
        public boolean apSupported;
        public String apNote = "";
        public List<ApDtos.ApAgentDto> apAgents = new ArrayList<>();
        public List<ApDtos.ApCtiDto> apCtis = new ArrayList<>();
    }

    public static class UnifiedDeleteExecuteRequest {
        public String customerName;
        public boolean continueOnLayerError = false;

        // Layer 3: Recsee + STT
        public boolean doRecsee;
        public List<RecseeDeleteTarget> recseeItems = new ArrayList<>();
        public boolean doSttChannel;
        public String sttRecId;
        public List<String> sttChannelExts = new ArrayList<>();
        public boolean doSttAccount;
        public List<String> sttAccountUserNums = new ArrayList<>();

        // Layer 2: AP Agents + Genesys Person + AP CTI
        public boolean doApAgents;
        public List<String> apAgentIds = new ArrayList<>();
        public boolean doApCtis;
        public List<ApDtos.ApCtiDto> apCtiTargets = new ArrayList<>();
        public boolean doPerson;
        public List<PersonManagePayloadItem> personTargets = new ArrayList<>();

        // Layer 1: Genesys Config + OXE
        public boolean doGenesysConfig;
        public String dnSpec;
        public String ctiSpec;
        public boolean doAgentDn = true;
        public boolean doPlace = true;
        public boolean doAgentLogin = true;
        public boolean doAcdPosition = true;
        public boolean doOxe;
        public Integer oxeNodeNumber;
        public String oxeTargetNode;
    }

    public static class UnifiedLayerResult {
        public int layer;
        public String stepName = "";
        public String status = "";
        public int deletedCount;
        public int skippedCount;
        public int failedCount;
        public List<String> logs = new ArrayList<>();
        public String error = "";
    }

    public static class UnifiedDeleteExecuteResponse {
        public boolean ok = true;
        public String customer = "";
        public double elapsedSeconds;
        public Integer haltedAtLayer;
        public List<UnifiedLayerResult> layers = new ArrayList<>();
        public List<String> logs = new ArrayList<>();
    }
}
