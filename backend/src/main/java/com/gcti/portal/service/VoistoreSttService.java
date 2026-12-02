package com.gcti.portal.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.gcti.portal.dto.MediaDtos.MediaBatchActionResponse;
import com.gcti.portal.dto.MediaDtos.MediaBatchResultItem;
import com.gcti.portal.dto.MediaDtos.MediaTestResponse;
import com.gcti.portal.dto.MediaDtos.SttAccountCreateRequest;
import com.gcti.portal.dto.MediaDtos.SttAccountDeleteRequest;
import com.gcti.portal.dto.MediaDtos.SttAccountDto;
import com.gcti.portal.dto.MediaDtos.SttAccountItemInput;
import com.gcti.portal.dto.MediaDtos.SttAccountModifyRequest;
import com.gcti.portal.dto.MediaDtos.SttAuthGroupDto;
import com.gcti.portal.dto.MediaDtos.SttChannelCreateRequest;
import com.gcti.portal.dto.MediaDtos.SttChannelDeleteRequest;
import com.gcti.portal.dto.MediaDtos.SttChannelDto;
import com.gcti.portal.dto.MediaDtos.SttChannelItemInput;
import com.gcti.portal.dto.MediaDtos.SttChannelModifyRequest;
import com.gcti.portal.dto.MediaDtos.SttGroupNodeDto;
import com.gcti.portal.dto.MediaDtos.SttLicenseServerDto;
import com.gcti.portal.dto.MediaDtos.SttOverviewResponse;
import com.gcti.portal.dto.MediaDtos.SttServerNodeDto;
import com.gcti.portal.dto.MediaDtos.SttTestRequest;
import com.gcti.portal.service.MediaHttpSupport.HttpResult;
import com.gcti.portal.service.MediaHttpSupport.SessionClient;
import java.net.URLEncoder;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.Deque;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.springframework.stereotype.Service;

/**
 * Voistore STT 채널 (1~N 라이선스 빈 슬롯 자동 배정) 및 상담사 계정 (t_account + t_group) 관리 서비스.
 */
@Service
public class VoistoreSttService {

    public static final String CONFIG_KEY = "stt.config";
    public static final String SECRET_KEY = "stt.secret";
    private static final String CRYPTO_DOMAIN = "stt:";
    private static final String DEFAULT_BASE_URL = "https://voistore.lbucess.com:8443";

    private final PortalSecretService secretService;
    private final AuditService auditService;

    public VoistoreSttService(PortalSecretService secretService, AuditService auditService) {
        this.secretService = secretService;
        this.auditService = auditService;
    }

    public static class SttConfig {
        public boolean enabled;
        public String baseUrl = DEFAULT_BASE_URL;
        public String username = "";
        public String password = "";
        public String defaultRecId = "210101";
        public String defaultTrigger = "265";
        public String defaultExtIp = "0.0.0.0";
        public String defaultAuthType = "1000";
        public String defaultUserPw = "ucess1!";
        public boolean forceDuplicateLogin = true;
        public boolean trustSelfSigned = true;
        public boolean hasPassword;
        public boolean configured;
    }

    public void saveSecretsFromSettingsMap(Map<String, Object> map) {
        secretService.savePasswordSecretFromMap(map, SECRET_KEY, CRYPTO_DOMAIN);
    }

    public void enrichSettingsView(Map<String, Object> map) {
        if (map == null) return;
        map.remove("password");
        map.remove("clearPassword");
        map.remove("passwordEnc");

        map.putIfAbsent("enabled", true);
        map.putIfAbsent("baseUrl", DEFAULT_BASE_URL);
        map.putIfAbsent("username", "");
        map.putIfAbsent("defaultRecId", "210101");
        map.putIfAbsent("defaultTrigger", "265");
        map.putIfAbsent("defaultExtIp", "0.0.0.0");
        map.putIfAbsent("defaultAuthType", "1000");
        map.putIfAbsent("defaultUserPw", "ucess1!");
        map.putIfAbsent("forceDuplicateLogin", true);
        map.putIfAbsent("trustSelfSigned", true);

        boolean hasPw = secretService.hasStoredPassword(SECRET_KEY);
        boolean configured = !str(map.get("baseUrl")).isEmpty() && !str(map.get("username")).isEmpty() && hasPw;
        map.put("hasPassword", hasPw);
        map.put("configured", configured);
    }

    public SttConfig loadConfig() {
        Map<String, Object> m = secretService.readSettingMap(CONFIG_KEY);
        SttConfig cfg = new SttConfig();
        cfg.enabled = m.isEmpty() || !Boolean.FALSE.equals(m.get("enabled"));
        cfg.baseUrl = MediaHttpSupport.normalizeBaseUrl(strOr(m.get("baseUrl"), DEFAULT_BASE_URL));
        cfg.username = str(m.get("username"));
        cfg.defaultRecId = strOr(m.get("defaultRecId"), "210101");
        cfg.defaultTrigger = strOr(m.get("defaultTrigger"), "265");
        cfg.defaultExtIp = strOr(m.get("defaultExtIp"), "0.0.0.0");
        cfg.defaultAuthType = strOr(m.get("defaultAuthType"), "1000");
        cfg.defaultUserPw = strOr(m.get("defaultUserPw"), "ucess1!");
        cfg.forceDuplicateLogin = !Boolean.FALSE.equals(m.get("forceDuplicateLogin"));
        cfg.trustSelfSigned = !Boolean.FALSE.equals(m.get("trustSelfSigned"));
        cfg.password = secretService.loadDecryptedPassword(SECRET_KEY, CRYPTO_DOMAIN);
        cfg.hasPassword = !cfg.password.isEmpty();
        cfg.configured = !cfg.baseUrl.isEmpty() && !cfg.username.isEmpty() && cfg.hasPassword;
        return cfg;
    }

    public MediaTestResponse testConnection(SttTestRequest req) {
        long startNs = System.nanoTime();
        SttConfig saved = loadConfig();
        String baseUrl = (req != null && !str(req.baseUrl).isEmpty())
                ? MediaHttpSupport.normalizeBaseUrl(req.baseUrl)
                : saved.baseUrl;
        String user = (req != null && !str(req.username).isEmpty()) ? req.username.trim() : saved.username;
        String pass = (req != null && req.password != null && !req.password.isEmpty()) ? req.password : saved.password;
        boolean forceDup = (req != null && req.forceDuplicateLogin != null)
                ? req.forceDuplicateLogin
                : saved.forceDuplicateLogin;
        boolean trust = (req != null && req.trustSelfSigned != null) ? req.trustSelfSigned : saved.trustSelfSigned;

        MediaTestResponse resp = new MediaTestResponse();
        resp.baseUrl = baseUrl;
        resp.username = user;

        if (baseUrl.isEmpty() || user.isEmpty() || pass.isEmpty()) {
            resp.ok = false;
            resp.error = "Voistore STT URL, 계정 ID, 비밀번호가 모두 필요합니다.";
            return resp;
        }

        try {
            SttConfig temp = new SttConfig();
            temp.enabled = true;
            temp.configured = true;
            temp.baseUrl = baseUrl;
            temp.username = user;
            temp.password = pass;
            temp.defaultRecId = saved.defaultRecId;
            temp.forceDuplicateLogin = forceDup;
            temp.trustSelfSigned = trust;

            String summary = withSession(temp, client -> {
                List<SttLicenseServerDto> lics = fetchLicenses(client);
                List<SttGroupNodeDto> groups = fetchGroupTree(client);
                int norm = lics.isEmpty() ? 0 : lics.get(0).normalCount;
                int used = lics.isEmpty() ? 0 : lics.get(0).usedCount;
                int avail = lics.isEmpty() ? 0 : lics.get(0).availableCount;
                return "라이선스 " + used + "/" + norm + " (잔여 " + avail + "), 소속그룹 " + groups.size() + "개 확인";
            });
            resp.ok = true;
            resp.summary = summary;
            auditService.recordSimple("CONNECT", "STT", "ConnectionTest", baseUrl, "", "", summary);
        } catch (Exception ex) {
            resp.ok = false;
            resp.error = ex.getMessage();
            auditService.recordSimple("ERROR", "STT", "ConnectionTest", baseUrl, "", "", ex.getMessage());
        }
        resp.elapsedSeconds = round2((System.nanoTime() - startNs) / 1_000_000_000.0);
        return resp;
    }

    public SttOverviewResponse getOverview(String recIdOverride) {
        long startNs = System.nanoTime();
        SttConfig cfg = loadConfig();
        SttOverviewResponse resp = new SttOverviewResponse();
        resp.configured = cfg.configured;
        resp.enabled = cfg.enabled;
        resp.baseUrl = cfg.baseUrl;
        resp.defaultRecId = cfg.defaultRecId;
        resp.defaultTrigger = cfg.defaultTrigger;
        resp.defaultExtIp = cfg.defaultExtIp;
        resp.defaultAuthType = cfg.defaultAuthType;
        resp.defaultUserPw = cfg.defaultUserPw;

        if (!cfg.enabled || !cfg.configured) {
            resp.error = "Voistore STT 연동 설정이 완료되지 않았습니다. [연결 관리]에서 URL과 관리자 계정을 저장하세요.";
            return resp;
        }

        String recId = !str(recIdOverride).isEmpty() ? str(recIdOverride) : cfg.defaultRecId;
        try {
            withSession(cfg, client -> {
                resp.licenses = fetchLicenses(client);
                resp.servers = fetchServers(client);
                resp.channels = fetchChannels(client, recId);
                resp.groups = fetchGroupTree(client);
                resp.authGroups = fetchAuthGroups(client);
                resp.accounts = fetchAccounts(client);

                SttLicenseServerDto matchedLic = findLicenseForRecId(resp.licenses, recId);
                resp.normalLimit = matchedLic != null && matchedLic.normalCount > 0 ? matchedLic.normalCount : 100;
                resp.availableCount = matchedLic != null
                        ? matchedLic.availableCount
                        : Math.max(0, resp.normalLimit - resp.channels.size());
                resp.freeSlots = computeFreeSlots(resp.channels, resp.normalLimit);
                return null;
            });
        } catch (Exception ex) {
            resp.error = ex.getMessage();
        }
        resp.elapsedSeconds = round2((System.nanoTime() - startNs) / 1_000_000_000.0);
        return resp;
    }

    // ==================== STT Channels ====================

    public MediaBatchActionResponse createChannels(SttChannelCreateRequest req) {
        long startNs = System.nanoTime();
        SttConfig cfg = loadConfig();
        requireReady(cfg);
        if (req == null || req.items == null || req.items.isEmpty()) {
            throw new IllegalArgumentException("등록할 STT 채널 항목이 없습니다.");
        }

        String recId = !str(req.recId).isEmpty() ? str(req.recId) : cfg.defaultRecId;
        String trigger = !str(req.trigger).isEmpty() ? str(req.trigger) : cfg.defaultTrigger;
        String extIp = !str(req.extIp).isEmpty() ? str(req.extIp) : cfg.defaultExtIp;

        MediaBatchActionResponse resp = new MediaBatchActionResponse();
        resp.action = "STT_CHANNEL_CREATE";

        withSession(cfg, client -> {
            List<SttLicenseServerDto> lics = fetchLicenses(client);
            SttLicenseServerDto lic = findLicenseForRecId(lics, recId);
            int normalLimit = lic != null && lic.normalCount > 0 ? lic.normalCount : 100;
            int remainingLic = lic != null ? lic.availableCount : normalLimit;

            List<SttChannelDto> existing = fetchChannels(client, recId);
            Set<String> usedExts = new HashSet<>();
            Set<String> usedIps = new HashSet<>();
            for (SttChannelDto c : existing) {
                if (!c.ext.isEmpty()) usedExts.add(c.ext);
                if (!c.voIP.isEmpty()) usedIps.add(c.voIP);
            }

            List<Integer> freeList = computeFreeSlots(existing, normalLimit);
            Deque<Integer> freeQueue = new ArrayDeque<>(freeList);
            Set<Integer> usedChNums = new HashSet<>();
            for (SttChannelDto c : existing) usedChNums.add(c.chNum);

            resp.logs.add("[STT 채널 등록] Recorder=" + recId + " (잔여 라이선스 " + remainingLic + " / 빈 슬롯 " + freeList.size() + "개)");

            for (SttChannelItemInput item : req.items) {
                String ext = str(item.ext);
                String voIP = str(item.voIP);
                MediaBatchResultItem row = new MediaBatchResultItem();
                row.target = ext;
                row.subTarget = voIP;

                if (ext.isEmpty() || voIP.isEmpty()) {
                    row.status = "FAILED";
                    row.detail = "내선번호와 VOIP IP가 모두 필요합니다.";
                    resp.failedCount++;
                    resp.ok = false;
                    resp.results.add(row);
                    continue;
                }
                if (usedExts.contains(ext)) {
                    row.status = "SKIPPED";
                    row.detail = "이미 등록된 내선번호";
                    resp.skippedCount++;
                    resp.logs.add("  [건너뜀] 내선 " + ext + " -> 이미 등록됨");
                    resp.results.add(row);
                    continue;
                }
                if (usedIps.contains(voIP)) {
                    row.status = "SKIPPED";
                    row.detail = "이미 사용 중인 VOIP IP (" + voIP + ")";
                    resp.skippedCount++;
                    resp.logs.add("  [건너뜀] 내선 " + ext + " -> VOIP IP 중복 (" + voIP + ")");
                    resp.results.add(row);
                    continue;
                }
                if (remainingLic <= 0) {
                    row.status = "FAILED";
                    row.detail = "STT 라이선스 부족 (잔여 0개)";
                    resp.failedCount++;
                    resp.ok = false;
                    resp.logs.add("  [실패] 내선 " + ext + " -> STT 라이선스 초과");
                    resp.results.add(row);
                    continue;
                }

                Integer chosenCh = item.chNum;
                if (chosenCh != null) {
                    if (chosenCh < 1 || chosenCh > normalLimit) {
                        row.status = "FAILED";
                        row.detail = "채널 번호 범위 초과 (1~" + normalLimit + "): " + chosenCh;
                        resp.failedCount++;
                        resp.ok = false;
                        resp.results.add(row);
                        continue;
                    }
                    if (usedChNums.contains(chosenCh)) {
                        row.status = "FAILED";
                        row.detail = "지정한 채널 #" + chosenCh + "가 이미 사용 중입니다.";
                        resp.failedCount++;
                        resp.ok = false;
                        resp.results.add(row);
                        continue;
                    }
                    freeQueue.remove(chosenCh);
                } else {
                    while (!freeQueue.isEmpty() && usedChNums.contains(freeQueue.peekFirst())) {
                        freeQueue.pollFirst();
                    }
                    if (freeQueue.isEmpty()) {
                        row.status = "FAILED";
                        row.detail = "1~" + normalLimit + " 범위 내 사용 가능한 빈 채널 번호가 없습니다.";
                        resp.failedCount++;
                        resp.ok = false;
                        resp.results.add(row);
                        continue;
                    }
                    chosenCh = freeQueue.pollFirst();
                }

                try {
                    Map<String, Object> body = new LinkedHashMap<>();
                    body.put("method", "insertExtInfo");
                    body.put("ext", ext);
                    body.put("recID", recId);
                    body.put("chNum", Integer.toString(chosenCh));
                    body.put("extIp", extIp);
                    body.put("voIP", voIP);
                    body.put("trigger", trigger);
                    body.put("tr", "0");
                    body.put("tf", "0");
                    body.put("gain", "0");
                    body.put("sharedExt", "");
                    body.put("deviceName", "");
                    body.put("loopCount", "0");
                    body.put("normalChannelCnt", Integer.toString(normalLimit));

                    HttpResult res = client.postJson("/insertExtInfo.do", body);
                    assertMutationOk("STT 채널 등록 (" + ext + ")", res);

                    usedExts.add(ext);
                    usedIps.add(voIP);
                    usedChNums.add(chosenCh);
                    remainingLic--;

                    row.status = "CREATED";
                    row.subTarget = "CH#" + chosenCh + " (" + voIP + ")";
                    row.detail = "Recorder=" + recId + ", Trigger=" + trigger;
                    resp.successCount++;
                    resp.logs.add("  [등록 완료] 내선 " + ext + " -> CH#" + chosenCh + " (VOIP=" + voIP + ")");
                    auditService.recordSimple("CREATE", "STT", "Channel", ext, "", recId,
                            "CH#" + chosenCh + ", VOIP=" + voIP + ", Trigger=" + trigger);
                } catch (Exception ex) {
                    row.status = "FAILED";
                    row.detail = ex.getMessage();
                    resp.failedCount++;
                    resp.ok = false;
                    resp.logs.add("  [등록 실패] 내선 " + ext + " -> " + ex.getMessage());
                    auditService.recordSimple("ERROR", "STT", "Channel", ext, "", recId, ex.getMessage());
                }
                resp.results.add(row);
            }
            return null;
        });

        resp.elapsedSeconds = round2((System.nanoTime() - startNs) / 1_000_000_000.0);
        return resp;
    }

    public MediaBatchActionResponse modifyChannel(SttChannelModifyRequest req) {
        long startNs = System.nanoTime();
        SttConfig cfg = loadConfig();
        requireReady(cfg);
        if (req == null || str(req.ext).isEmpty() || req.chNum == null) {
            throw new IllegalArgumentException("수정할 STT 내선번호와 채널 번호가 필요합니다.");
        }
        String recId = !str(req.recId).isEmpty() ? str(req.recId) : cfg.defaultRecId;

        MediaBatchActionResponse resp = new MediaBatchActionResponse();
        resp.action = "STT_CHANNEL_MODIFY";

        withSession(cfg, client -> {
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("method", "modifyExtInfo");
            body.put("ext", str(req.ext));
            body.put("recID", recId);
            body.put("chNum", Integer.toString(req.chNum));
            body.put("extIp", strOr(req.extIp, cfg.defaultExtIp));
            body.put("voIP", str(req.voIP));
            body.put("trigger", strOr(req.trigger, cfg.defaultTrigger));
            body.put("sharedExt", str(req.sharedExt));
            body.put("deviceName", str(req.deviceName));

            HttpResult res = client.postJson("/modifyExtInfo.do", body);
            assertMutationOk("STT 채널 수정 (" + str(req.ext) + ")", res);

            MediaBatchResultItem item = new MediaBatchResultItem();
            item.target = str(req.ext);
            item.subTarget = "CH#" + req.chNum;
            item.status = "UPDATED";
            item.detail = "VOIP=" + str(req.voIP);
            resp.results.add(item);
            resp.successCount++;
            resp.logs.add("[STT 채널 수정 완료] 내선 " + str(req.ext) + " CH#" + req.chNum);
            auditService.recordSimple("UPDATE", "STT", "Channel", str(req.ext), "", recId,
                    "CH#" + req.chNum + ", VOIP=" + str(req.voIP));
            return null;
        });

        resp.elapsedSeconds = round2((System.nanoTime() - startNs) / 1_000_000_000.0);
        return resp;
    }

    public MediaBatchActionResponse deleteChannels(SttChannelDeleteRequest req) {
        long startNs = System.nanoTime();
        SttConfig cfg = loadConfig();
        requireReady(cfg);
        if (req == null || req.exts == null || req.exts.isEmpty()) {
            throw new IllegalArgumentException("삭제할 STT 채널 내선 목록이 없습니다.");
        }
        String recId = !str(req.recId).isEmpty() ? str(req.recId) : cfg.defaultRecId;

        MediaBatchActionResponse resp = new MediaBatchActionResponse();
        resp.action = "STT_CHANNEL_DELETE";

        withSession(cfg, client -> {
            List<SttChannelDto> live = fetchChannels(client, recId);
            Map<String, SttChannelDto> byExt = new HashMap<>();
            for (SttChannelDto ch : live) byExt.put(ch.ext, ch);

            for (String rawExt : req.exts) {
                String ext = str(rawExt);
                if (ext.isEmpty()) continue;
                MediaBatchResultItem item = new MediaBatchResultItem();
                item.target = ext;

                SttChannelDto matched = byExt.get(ext);
                if (matched == null) {
                    item.status = "SKIPPED";
                    item.detail = "STT 채널 미존재";
                    resp.skippedCount++;
                    resp.logs.add("  [건너뜀] STT 채널 내선 " + ext + " -> 미존재");
                    resp.results.add(item);
                    continue;
                }

                try {
                    Map<String, Object> body = new LinkedHashMap<>();
                    body.put("method", "deleteExtInfo");
                    body.put("ext", ext);
                    body.put("recID", !matched.recId.isEmpty() ? matched.recId : recId);
                    HttpResult res = client.postJson("/deleteExtInfo.do", body);
                    assertMutationOk("STT 채널 삭제 (" + ext + ")", res);

                    item.status = "DELETED";
                    item.subTarget = "CH#" + matched.chNum;
                    item.detail = "VOIP=" + matched.voIP;
                    resp.successCount++;
                    resp.logs.add("  [삭제 완료] STT 채널 내선 " + ext + " (CH#" + matched.chNum + ")");
                    auditService.recordSimple("DELETE", "STT", "Channel", ext, "", recId,
                            "CH#" + matched.chNum + ", VOIP=" + matched.voIP);
                } catch (Exception ex) {
                    item.status = "FAILED";
                    item.detail = ex.getMessage();
                    resp.failedCount++;
                    resp.ok = false;
                    resp.logs.add("  [삭제 실패] STT 채널 " + ext + " -> " + ex.getMessage());
                    auditService.recordSimple("ERROR", "STT", "ChannelDelete", ext, "", recId, ex.getMessage());
                }
                resp.results.add(item);
            }
            return null;
        });

        resp.elapsedSeconds = round2((System.nanoTime() - startNs) / 1_000_000_000.0);
        return resp;
    }

    // ==================== STT Agent Accounts (t_account) ====================

    public MediaBatchActionResponse createAccounts(SttAccountCreateRequest req) {
        long startNs = System.nanoTime();
        SttConfig cfg = loadConfig();
        requireReady(cfg);
        if (req == null || req.items == null || req.items.isEmpty()) {
            throw new IllegalArgumentException("생성할 STT 상담사 계정 목록이 없습니다.");
        }

        String defGroup = str(req.defaultGroupNum);
        String defAuth = strOr(req.defaultAuthType, cfg.defaultAuthType);
        String defPw = strOr(req.defaultPassword, cfg.defaultUserPw);

        MediaBatchActionResponse resp = new MediaBatchActionResponse();
        resp.action = "STT_ACCOUNT_CREATE";

        withSession(cfg, client -> {
            List<SttAccountDto> existing = fetchAccounts(client);
            Set<String> usedIdsLower = new HashSet<>();
            for (SttAccountDto a : existing) {
                if (!a.userId.isEmpty()) usedIdsLower.add(a.userId.toLowerCase(Locale.ROOT));
            }
            Map<String, String> encryptedPwCache = new HashMap<>();

            resp.logs.add("[STT 계정 생성] 대상 " + req.items.size() + "건");
            for (SttAccountItemInput item : req.items) {
                String uid = str(item.userId);
                String uname = strOr(item.userName, uid);
                String grp = strOr(item.groupNum, defGroup);
                String auth = strOr(item.authType, defAuth);
                String rawPw = !str(item.userPw).isEmpty() ? item.userPw : defPw;
                String ext = str(item.ext);
                String ctiId = str(item.ctiId);
                String voIP = str(item.voIP);

                MediaBatchResultItem row = new MediaBatchResultItem();
                row.target = uid;
                row.subTarget = uname + (ext.isEmpty() ? "" : " (" + ext + ")");

                if (uid.isEmpty() || uname.isEmpty() || grp.isEmpty()) {
                    row.status = "FAILED";
                    row.detail = "상담사 ID, 상담사명, 소속그룹은 필수입니다.";
                    resp.failedCount++;
                    resp.ok = false;
                    resp.results.add(row);
                    continue;
                }
                if (usedIdsLower.contains(uid.toLowerCase(Locale.ROOT))) {
                    row.status = "SKIPPED";
                    row.detail = "이미 존재하는 STT 상담사 ID";
                    resp.skippedCount++;
                    resp.logs.add("  [건너뜀] " + uid + " (" + uname + ") -> 이미 존재");
                    resp.results.add(row);
                    continue;
                }

                try {
                    String aesPw = encryptedPwCache.computeIfAbsent(rawPw, pw -> fetchAesEncryptedPassword(client, pw));
                    Map<String, Object> body = new LinkedHashMap<>();
                    body.put("method", "insertAccount");
                    body.put("groupNum", grp);
                    body.put("userName", uname);
                    body.put("userID", uid);
                    body.put("userPW", aesPw);
                    body.put("ext", ext);
                    body.put("descr", "");
                    body.put("joinBeginDate", "");
                    body.put("joinEndDate", "");
                    body.put("ctiID", ctiId);
                    body.put("userEmail", "");
                    body.put("identityNumber", "N");
                    body.put("userPhone", "");
                    body.put("userFax", voIP);
                    body.put("authType", auth);

                    HttpResult res = client.postJson("/insertAccount.do", body);
                    assertMutationOk("STT 계정 생성 (" + uid + ")", res);

                    usedIdsLower.add(uid.toLowerCase(Locale.ROOT));
                    row.status = "CREATED";
                    row.detail = "그룹=" + grp + ", 내선=" + ext + ", CTI=" + ctiId + ", IP=" + voIP;
                    resp.successCount++;
                    resp.logs.add("  [생성 완료] " + uid + " (" + uname + ") -> " + row.detail);
                    auditService.recordSimple("CREATE", "STT", "Account", uid, "", grp,
                            "userName=" + uname + ", ext=" + ext + ", cti=" + ctiId + ", voip=" + voIP);
                } catch (Exception ex) {
                    row.status = "FAILED";
                    row.detail = ex.getMessage();
                    resp.failedCount++;
                    resp.ok = false;
                    resp.logs.add("  [생성 실패] " + uid + " -> " + ex.getMessage());
                    auditService.recordSimple("ERROR", "STT", "AccountCreate", uid, "", grp, ex.getMessage());
                }
                resp.results.add(row);
            }
            return null;
        });

        resp.elapsedSeconds = round2((System.nanoTime() - startNs) / 1_000_000_000.0);
        return resp;
    }

    public MediaBatchActionResponse modifyAccount(SttAccountModifyRequest req) {
        long startNs = System.nanoTime();
        SttConfig cfg = loadConfig();
        requireReady(cfg);
        if (req == null || str(req.userNum).isEmpty() || str(req.userId).isEmpty()) {
            throw new IllegalArgumentException("수정할 STT 계정 userNum과 userID가 필요합니다.");
        }

        MediaBatchActionResponse resp = new MediaBatchActionResponse();
        resp.action = "STT_ACCOUNT_MODIFY";

        withSession(cfg, client -> {
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("method", "modifyAccount");
            body.put("userNum", str(req.userNum));
            body.put("userID", str(req.userId));
            body.put("userName", str(req.userName));
            body.put("ext", str(req.ext));
            body.put("descr", "");
            body.put("joinBeginDate", "");
            body.put("joinEndDate", "");
            body.put("ctiID", str(req.ctiId));
            body.put("userEmail", "");
            body.put("userPhone", "");
            body.put("userFax", str(req.voIP));
            body.put("authType", strOr(req.authType, cfg.defaultAuthType));
            body.put("status", req.status != null ? Integer.toString(req.status) : "1");
            if (req.userPw != null && !req.userPw.trim().isEmpty()) {
                String aes = fetchAesEncryptedPassword(client, req.userPw.trim());
                body.put("userPW", aes);
                body.put("userConfirmPW", aes);
            }

            HttpResult res = client.postJson("/modifyAccount.do", body);
            assertMutationOk("STT 계정 수정 (" + str(req.userId) + ")", res);

            MediaBatchResultItem item = new MediaBatchResultItem();
            item.target = str(req.userId);
            item.subTarget = str(req.userName);
            item.status = "UPDATED";
            item.detail = "ext=" + str(req.ext) + ", cti=" + str(req.ctiId) + ", IP=" + str(req.voIP);
            resp.results.add(item);
            resp.successCount++;
            resp.logs.add("[STT 계정 수정 완료] " + str(req.userId) + " (" + str(req.userName) + ")");
            auditService.recordSimple("UPDATE", "STT", "Account", str(req.userId), "", "", item.detail);
            return null;
        });

        resp.elapsedSeconds = round2((System.nanoTime() - startNs) / 1_000_000_000.0);
        return resp;
    }

    public MediaBatchActionResponse deleteAccounts(SttAccountDeleteRequest req) {
        long startNs = System.nanoTime();
        SttConfig cfg = loadConfig();
        requireReady(cfg);
        if (req == null || req.userNums == null || req.userNums.isEmpty()) {
            throw new IllegalArgumentException("삭제할 STT 계정 userNum 목록이 없습니다.");
        }

        MediaBatchActionResponse resp = new MediaBatchActionResponse();
        resp.action = "STT_ACCOUNT_DELETE";

        withSession(cfg, client -> {
            List<SttAccountDto> live = fetchAccounts(client);
            Map<String, SttAccountDto> byNum = new HashMap<>();
            for (SttAccountDto a : live) byNum.put(a.userNum, a);

            List<SttAccountDto> validTargets = new ArrayList<>();
            List<String> validUserNums = new ArrayList<>();
            for (String rawNum : req.userNums) {
                String num = str(rawNum);
                if (num.isEmpty()) continue;
                SttAccountDto matched = byNum.get(num);
                if (matched == null) {
                    MediaBatchResultItem sk = new MediaBatchResultItem();
                    sk.target = num;
                    sk.status = "SKIPPED";
                    sk.detail = "STT 계정 미존재";
                    resp.skippedCount++;
                    resp.results.add(sk);
                } else {
                    validTargets.add(matched);
                    validUserNums.add(matched.userNum);
                }
            }

            if (validUserNums.isEmpty()) {
                resp.logs.add("[STT 계정 삭제] 실제 존재하는 대상 없음");
                return null;
            }

            try {
                Map<String, Object> body = new LinkedHashMap<>();
                body.put("method", "deleteAccount");
                body.put("userList", String.join(",", validUserNums));
                HttpResult res = client.postJson("/deleteAccount.do", body);
                assertMutationOk("STT 계정 일괄 삭제", res);

                for (SttAccountDto a : validTargets) {
                    MediaBatchResultItem ok = new MediaBatchResultItem();
                    ok.target = a.userId;
                    ok.subTarget = a.userName + " (#" + a.userNum + ")";
                    ok.status = "DELETED";
                    ok.detail = "ext=" + a.ext + ", cti=" + a.ctiId;
                    resp.results.add(ok);
                    resp.successCount++;
                    resp.logs.add("  [삭제 완료] STT 계정 " + a.userId + " (" + a.userName + ")");
                    auditService.recordSimple("DELETE", "STT", "Account", a.userId, "", a.groupNum,
                            "userNum=" + a.userNum + ", ext=" + a.ext);
                }
            } catch (Exception ex) {
                resp.ok = false;
                for (SttAccountDto a : validTargets) {
                    MediaBatchResultItem fail = new MediaBatchResultItem();
                    fail.target = a.userId;
                    fail.subTarget = "#" + a.userNum;
                    fail.status = "FAILED";
                    fail.detail = ex.getMessage();
                    resp.results.add(fail);
                    resp.failedCount++;
                }
                resp.logs.add("  [삭제 실패] " + ex.getMessage());
                auditService.recordSimple("ERROR", "STT", "AccountDelete", String.join(",", validUserNums), "", "", ex.getMessage());
            }
            return null;
        });

        resp.elapsedSeconds = round2((System.nanoTime() - startNs) / 1_000_000_000.0);
        return resp;
    }

    public ScanMatchBundle findMatches(List<String> exts, List<String> ctis, List<String> empIds, List<String> userNames) {
        ScanMatchBundle out = new ScanMatchBundle();
        SttConfig cfg = loadConfig();
        if (!cfg.enabled || !cfg.configured) return out;

        Set<String> extSet = new LinkedHashSet<>();
        if (exts != null) for (String e : exts) if (!str(e).isEmpty()) extSet.add(str(e));

        Set<String> ctiSet = new LinkedHashSet<>();
        if (ctis != null) for (String c : ctis) if (!str(c).isEmpty()) ctiSet.add(str(c));

        Set<String> idLowerSet = new LinkedHashSet<>();
        if (empIds != null) for (String id : empIds) if (!str(id).isEmpty()) idLowerSet.add(str(id).toLowerCase(Locale.ROOT));

        Set<String> nameSet = new LinkedHashSet<>();
        if (userNames != null) for (String u : userNames) if (!str(u).isEmpty()) nameSet.add(str(u).toLowerCase(Locale.ROOT));

        withSession(cfg, client -> {
            List<SttChannelDto> chs = fetchChannels(client, cfg.defaultRecId);
            for (SttChannelDto ch : chs) {
                if (extSet.contains(ch.ext)) {
                    out.channels.add(ch);
                }
            }
            List<SttAccountDto> accts = fetchAccounts(client);
            for (SttAccountDto a : accts) {
                boolean match = (!a.ext.isEmpty() && extSet.contains(a.ext))
                        || (!a.ctiId.isEmpty() && ctiSet.contains(a.ctiId))
                        || (!a.userId.isEmpty() && idLowerSet.contains(a.userId.toLowerCase(Locale.ROOT)))
                        || (!a.userName.isEmpty() && nameSet.contains(a.userName.toLowerCase(Locale.ROOT)));
                if (match) {
                    out.accounts.add(a);
                }
            }
            return null;
        });
        return out;
    }

    public static class ScanMatchBundle {
        public final List<SttChannelDto> channels = new ArrayList<>();
        public final List<SttAccountDto> accounts = new ArrayList<>();
    }

    // ==================== Voistore Protocol Internals ====================

    @FunctionalInterface
    private interface SessionAction<T> {
        T apply(SessionClient client) throws Exception;
    }

    private <T> T withSession(SttConfig cfg, SessionAction<T> fn) {
        SessionClient client = new SessionClient(cfg.baseUrl, cfg.trustSelfSigned);
        boolean loggedIn = false;
        try {
            String aesPw = fetchAesEncryptedPassword(client, cfg.password);
            HttpResult initPage = client.get("/");
            if (initPage.statusCode >= 400) {
                throw new IllegalStateException("Voistore STT 접속 실패 (HTTP " + initPage.statusCode + ")");
            }

            JsonNode loginNode = attemptLogin(client, cfg.username, aesPw, "");
            String code = loginNode.path("returnCode").asText("");
            String rData = loginNode.path("returnData").asText("");
            if ("2000".equals(code)) {
                if (cfg.forceDuplicateLogin) {
                    loginNode = attemptLogin(client, cfg.username, aesPw, "Y");
                    code = loginNode.path("returnCode").asText("");
                    rData = loginNode.path("returnData").asText("");
                } else {
                    throw new IllegalStateException("Voistore 동일 계정 중복 로그인 상태입니다. [중복 로그인 자동 승계]를 켜거나 기존 세션을 로그아웃하세요.");
                }
            }
            if ((!"0000".equals(code) && !code.isEmpty() && !"1".equals(code)) || !rData.isEmpty()) {
                String rawMsg = loginNode.path("returnMsg").asText(loginNode.path("message").asText(""));
                String msg = !rawMsg.isEmpty() ? rawMsg : (!rData.isEmpty() ? rData : "code=" + code);
                throw new IllegalStateException("Voistore STT 로그인 실패: " + msg);
            }
            loggedIn = true;
            client.get("/preload.do?browser=Chrome&streaming_server=OK&ch_server=OK");
            return fn.apply(client);
        } catch (RuntimeException ex) {
            throw ex;
        } catch (Exception ex) {
            throw new IllegalStateException("Voistore STT API 실행 실패: " + ex.getMessage(), ex);
        } finally {
            if (loggedIn) {
                try {
                    client.get("/logout.do?type=logout&id=" + URLEncoder.encode(cfg.username, "UTF-8"));
                } catch (Exception ignored) {
                }
            }
        }
    }

    private JsonNode attemptLogin(SessionClient client, String user, String aesPw, String checkDup) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("userID", user);
        body.put("userPW", aesPw);
        body.put("checkDuplication", checkDup);
        body.put("fidoUse", "N");
        HttpResult res = client.postJson("/loginCheck.do", body);
        if (res.statusCode >= 400) {
            throw new IllegalStateException("Voistore 로그인 HTTP 오류 (" + res.statusCode + ")");
        }
        return res.asJson();
    }

    private String fetchAesEncryptedPassword(SessionClient client, String plainPw) {
        Map<String, String> params = new LinkedHashMap<>();
        params.put("Password", plainPw);
        HttpResult res = client.postForm("/getAESkey.do", params);
        JsonNode root = res.asJson();
        String key = root.path("AES256KEY").asText("");
        if (key.isEmpty()) {
            throw new IllegalStateException("Voistore /getAESkey.do 암호화 키 응답이 비어 있습니다.");
        }
        return key;
    }

    private List<SttLicenseServerDto> fetchLicenses(SessionClient client) {
        JsonNode root = assertQueryJson("라이선스 조회", client.postJson("/selectLicenseInfo.do", Collections.emptyMap()));
        JsonNode arr = root.path("aaData");
        List<SttLicenseServerDto> list = new ArrayList<>();
        if (arr.isArray()) {
            for (JsonNode n : arr) {
                SttLicenseServerDto d = new SttLicenseServerDto();
                d.serverId = n.path("serverid").asText("");
                d.serverAddr = n.path("serveraddr").asText("");
                d.normalCount = n.path("channelNomalCount").asInt(0);
                d.usedCount = n.path("channelUseCount").asInt(0);
                d.availableCount = n.path("channelAvailableCount").asInt(Math.max(0, d.normalCount - d.usedCount));
                list.add(d);
            }
        }
        return list;
    }

    private List<SttServerNodeDto> fetchServers(SessionClient client) {
        Map<String, String> params = new LinkedHashMap<>();
        params.put("method", "selectServerInfoList");
        HttpResult res = client.postForm("/selectServerInfoList.do", params);
        JsonNode root = assertQueryJson("서버 목록 조회", res);
        JsonNode arr = root.has("aaData") ? root.path("aaData") : root;
        List<SttServerNodeDto> list = new ArrayList<>();
        if (arr.isArray()) {
            for (JsonNode n : arr) {
                SttServerNodeDto s = new SttServerNodeDto();
                s.serverId = n.path("serverid").asText("");
                s.serverType = n.path("servertype").asText("");
                s.serverName = n.path("servername").asText("");
                s.serverIp = n.path("serverip").asText("");
                s.serverPort = n.path("serverport").asText("");
                list.add(s);
            }
        }
        return list;
    }

    private List<SttChannelDto> fetchChannels(SessionClient client, String recId) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("method", "selectExtList");
        body.put("recID", recId);
        body.put("dropExt", 0);
        body.put("schExtCondition", "");
        JsonNode root = assertQueryJson("STT 채널 목록 조회", client.postJson("/selectExtList.do", body));
        JsonNode arr = root.path("aaData");
        List<SttChannelDto> out = new ArrayList<>();
        if (arr.isArray()) {
            for (JsonNode n : arr) {
                SttChannelDto c = new SttChannelDto();
                c.ext = str(n.path("ext").asText(""));
                c.recId = strOr(n.path("recID").asText(""), recId);
                c.chNum = n.path("chNum").asInt(0);
                c.extIp = str(n.path("extIp").asText(""));
                c.voIP = str(n.path("voIP").asText(""));
                c.trigger = str(n.path("trigger").asText(""));
                c.deviceName = str(n.path("deviceName").asText(""));
                c.sharedExt = str(n.path("sharedExt").asText(""));
                c.serverName = str(n.path("serverName").asText(""));
                c.status = n.path("status").asInt(0);
                c.createTime = str(n.path("create_t").asText(""));
                c.modifyTime = str(n.path("modify_t").asText(""));
                if (!c.ext.isEmpty()) out.add(c);
            }
        }
        out.sort(Comparator.comparingInt((SttChannelDto c) -> c.chNum).thenComparing(c -> c.ext));
        return out;
    }

    private List<SttGroupNodeDto> fetchGroupTree(SessionClient client) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("authType", "0");
        body.put("authCode", "P17F00");
        body.put("userNum", "1000");
        JsonNode root = assertQueryJson("STT 그룹 트리 조회", client.postJson("/loadTreeData.do", body));
        JsonNode arr = root.path("TreeData");
        Map<String, SttGroupNodeDto> byId = new LinkedHashMap<>();
        if (arr.isArray()) {
            for (JsonNode n : arr) {
                SttGroupNodeDto g = new SttGroupNodeDto();
                g.id = n.path("id").asText("").trim();
                g.parentId = n.path("parent").asText("#").trim();
                g.text = n.path("text").asText(g.id);
                // TreeData mixes t_group nodes (numeric IDs) and t_account leaf nodes ("User<num>")
                if (g.id.isEmpty() || g.id.regionMatches(true, 0, "user", 0, 4)) continue;
                byId.put(g.id, g);
            }
        }
        for (SttGroupNodeDto g : byId.values()) {
            List<String> pathParts = new ArrayList<>();
            Set<String> guard = new HashSet<>();
            SttGroupNodeDto cur = g;
            while (cur != null && !guard.contains(cur.id)) {
                guard.add(cur.id);
                pathParts.add(cur.text);
                if ("#".equals(cur.parentId) || cur.parentId.isEmpty()) break;
                cur = byId.get(cur.parentId);
            }
            Collections.reverse(pathParts);
            g.depth = Math.max(0, pathParts.size() - 1);
            g.pathLabel = String.join(" > ", pathParts);
        }
        List<SttGroupNodeDto> result = new ArrayList<>(byId.values());
        result.sort(Comparator.comparing(g -> g.pathLabel));
        return result;
    }

    private List<SttAuthGroupDto> fetchAuthGroups(SessionClient client) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("method", "selectAuthTypeName");
        JsonNode root = assertQueryJson("STT 권한그룹 조회", client.postJson("/selectAuthTypeName.do", body));
        JsonNode arr = root.isArray() ? root : root.path("aaData");
        List<SttAuthGroupDto> out = new ArrayList<>();
        if (arr.isArray()) {
            for (JsonNode n : arr) {
                SttAuthGroupDto d = new SttAuthGroupDto();
                d.authType = n.path("authType").asText("");
                d.authTypeName = n.path("authTypeName").asText(d.authType);
                if (!d.authType.isEmpty()) out.add(d);
            }
        }
        return out;
    }

    private List<SttAccountDto> fetchAccounts(SessionClient client) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("method", "selectAccountListAll");
        body.put("dropAccount", "N");
        body.put("schAccountCondition", "");
        JsonNode root = assertQueryJson("STT 계정 목록 조회", client.postJson("/selectAccountListAll.do", body));
        JsonNode arr = root.path("aaData");
        List<SttAccountDto> out = new ArrayList<>();
        if (arr.isArray()) {
            for (JsonNode n : arr) {
                SttAccountDto a = new SttAccountDto();
                a.userNum = str(n.path("userNum").asText(""));
                a.userId = str(n.path("userID").asText(""));
                a.userName = str(n.path("userName").asText(""));
                a.ext = str(n.path("ext").asText(""));
                a.ctiId = str(n.path("ctiID").asText(""));
                a.userFax = str(n.path("userFax").asText(""));
                a.groupNum = str(n.path("groupNum").asText(""));
                a.groupName = str(n.path("groupName").asText(""));
                a.authType = str(n.path("authType").asText(""));
                a.authTypeName = str(n.path("authTypeName").asText(""));
                a.status = n.path("status").asInt(1);
                if (!a.userNum.isEmpty() || !a.userId.isEmpty()) {
                    out.add(a);
                }
            }
        }
        return out;
    }

    private static SttLicenseServerDto findLicenseForRecId(List<SttLicenseServerDto> lics, String recId) {
        for (SttLicenseServerDto l : lics) {
            if (l.serverId.equals(recId)) return l;
        }
        return lics.isEmpty() ? null : lics.get(0);
    }

    private static List<Integer> computeFreeSlots(List<SttChannelDto> channels, int normalLimit) {
        Set<Integer> used = new HashSet<>();
        for (SttChannelDto c : channels) {
            if (c.chNum > 0) used.add(c.chNum);
        }
        List<Integer> free = new ArrayList<>();
        for (int i = 1; i <= normalLimit; i++) {
            if (!used.contains(i)) free.add(i);
        }
        return free;
    }

    private static JsonNode assertQueryJson(String opLabel, HttpResult res) {
        if (res.statusCode >= 400) {
            throw new IllegalStateException(opLabel + " HTTP 오류 (" + res.statusCode + ")");
        }
        JsonNode root = res.asJson();
        if (root.isObject() && "1005".equals(root.path("returnCode").asText(""))) {
            throw new IllegalStateException(opLabel + " 세션 만료 또는 미인증 (returnCode=1005)");
        }
        return root;
    }

    private static void assertMutationOk(String opLabel, HttpResult res) {
        if (res.statusCode >= 400) {
            throw new IllegalStateException(opLabel + " HTTP 오류 (" + res.statusCode + "): " + res.previewBody());
        }
        String trimmed = res.body.trim();
        if (trimmed.isEmpty()) return;
        if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
            JsonNode n = res.asJson();
            String returnCode = n.path("returnCode").asText("");
            String success = n.path("success").asText("");
            String error = n.path("error").asText(n.path("errMsg").asText(""));
            String result = n.path("result").asText("");
            if (!error.isEmpty()) {
                throw new IllegalStateException(opLabel + " 실패: " + error);
            }
            if ("N".equalsIgnoreCase(success) || "false".equalsIgnoreCase(success)) {
                throw new IllegalStateException(opLabel + " 실패: " + res.previewBody());
            }
            if (!returnCode.isEmpty() && !"0000".equals(returnCode) && !"1".equals(returnCode) && !"0".equals(returnCode)) {
                String msg = n.path("returnMsg").asText(n.path("message").asText("code=" + returnCode));
                throw new IllegalStateException(opLabel + " 실패: " + msg);
            }
            if ("fail".equalsIgnoreCase(result) || "overlap".equalsIgnoreCase(result)
                    || "duplicate".equalsIgnoreCase(result) || "-1".equals(result) || "0".equals(result)) {
                throw new IllegalStateException(opLabel + " 실패: " + res.previewBody());
            }
        }
    }

    private static void requireReady(SttConfig cfg) {
        if (!cfg.enabled || !cfg.configured) {
            throw new IllegalStateException("Voistore STT 연동 설정이 완료되지 않았습니다. [연결 관리]에서 설정하세요.");
        }
    }

    private static String str(Object o) {
        return o == null ? "" : String.valueOf(o).trim();
    }

    private static String strOr(Object o, String fallback) {
        String s = str(o);
        return s.isEmpty() ? fallback : s;
    }

    private static double round2(double v) {
        return Math.round(v * 100.0) / 100.0;
    }
}
