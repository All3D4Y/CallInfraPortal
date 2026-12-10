package com.gcti.portal.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.gcti.portal.dto.MediaDtos.MediaBatchActionResponse;
import com.gcti.portal.dto.MediaDtos.MediaBatchResultItem;
import com.gcti.portal.dto.MediaDtos.MediaTestResponse;
import com.gcti.portal.dto.MediaDtos.RecseeChannelDto;
import com.gcti.portal.dto.MediaDtos.RecseeChannelItemInput;
import com.gcti.portal.dto.MediaDtos.RecseeChannelPairDto;
import com.gcti.portal.dto.MediaDtos.RecseeCreateRequest;
import com.gcti.portal.dto.MediaDtos.RecseeDeleteRequest;
import com.gcti.portal.dto.MediaDtos.RecseeDeleteTarget;
import com.gcti.portal.dto.MediaDtos.RecseeModifyRequest;
import com.gcti.portal.dto.MediaDtos.RecseeOverlapItemResult;
import com.gcti.portal.dto.MediaDtos.RecseeOverlapRequest;
import com.gcti.portal.dto.MediaDtos.RecseeOverlapResponse;
import com.gcti.portal.dto.MediaDtos.RecseeOverviewResponse;
import com.gcti.portal.dto.MediaDtos.RecseeSystemPairDto;
import com.gcti.portal.dto.MediaDtos.RecseeTestRequest;
import com.gcti.portal.service.MediaHttpSupport.HttpResult;
import com.gcti.portal.service.MediaHttpSupport.SessionClient;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.stereotype.Service;
import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.NodeList;

/**
 * Recsee 3P 녹취 채널 조회 · 라이선스 분석 · 메인/이중화(_dual) 동시 생성/수정/삭제 서비스.
 */
@Service
public class RecseeService {

    public static final String CONFIG_KEY = "recsee.config";
    public static final String SECRET_KEY = "recsee.secret";
    private static final String CRYPTO_DOMAIN = "recsee:";
    private static final String DEFAULT_BASE_URL = "https://10.62.130.219/recsee3p";
    private static final long PROC_MIN_GAP_MS = 350L;
    private static final long PROC_BUSY_RETRY_MS = 900L;
    private static final long PROC_BUSY_MAX_WAIT_MS = 45_000L;
    private static final long PROC_ERROR_RETRY_MS = 1000L;
    private static final int PROC_ERROR_MAX_ATTEMPTS = 2;

    private static final Pattern INPUT_TAG_PATTERN = Pattern.compile("<input\\b[^>]*>", Pattern.CASE_INSENSITIVE);
    private static final Pattern ATTR_ID_PATTERN = Pattern.compile("\\bid\\s*=\\s*[\"']([^\"']+)[\"']", Pattern.CASE_INSENSITIVE);
    private static final Pattern ATTR_VAL_PATTERN = Pattern.compile("\\bvalue\\s*=\\s*[\"']([^\"']*)[\"']", Pattern.CASE_INSENSITIVE);

    private final PortalSecretService secretService;
    private final AuditService auditService;
    private final Object procLock = new Object();
    private long lastProcFinishedAtMs = 0L;

    public RecseeService(PortalSecretService secretService, AuditService auditService) {
        this.secretService = secretService;
        this.auditService = auditService;
    }

    public static class RecseeConfig {
        public boolean enabled;
        public String baseUrl = DEFAULT_BASE_URL;
        public String username = "";
        public String password = "";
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
        map.putIfAbsent("trustSelfSigned", true);

        boolean hasPw = secretService.hasStoredPassword(SECRET_KEY);
        boolean configured = !str(map.get("baseUrl")).isEmpty() && !str(map.get("username")).isEmpty() && hasPw;
        map.put("hasPassword", hasPw);
        map.put("configured", configured);
    }

    public RecseeConfig loadConfig() {
        Map<String, Object> m = secretService.readSettingMap(CONFIG_KEY);
        RecseeConfig cfg = new RecseeConfig();
        cfg.enabled = m.isEmpty() || !Boolean.FALSE.equals(m.get("enabled"));
        cfg.baseUrl = MediaHttpSupport.normalizeBaseUrl(strOr(m.get("baseUrl"), DEFAULT_BASE_URL));
        cfg.username = str(m.get("username"));
        cfg.trustSelfSigned = !Boolean.FALSE.equals(m.get("trustSelfSigned"));
        cfg.password = secretService.loadDecryptedPassword(SECRET_KEY, CRYPTO_DOMAIN);
        cfg.hasPassword = !cfg.password.isEmpty();
        cfg.configured = !cfg.baseUrl.isEmpty() && !cfg.username.isEmpty() && cfg.hasPassword;
        return cfg;
    }

    public MediaTestResponse testConnection(RecseeTestRequest req) {
        long startNs = System.nanoTime();
        RecseeConfig saved = loadConfig();
        String baseUrl = (req != null && !str(req.baseUrl).isEmpty())
                ? MediaHttpSupport.normalizeBaseUrl(req.baseUrl)
                : saved.baseUrl;
        String user = (req != null && !str(req.username).isEmpty()) ? req.username.trim() : saved.username;
        String pass = (req != null && req.password != null && !req.password.isEmpty()) ? req.password : saved.password;
        boolean trust = (req != null && req.trustSelfSigned != null) ? req.trustSelfSigned : saved.trustSelfSigned;

        MediaTestResponse resp = new MediaTestResponse();
        resp.baseUrl = baseUrl;
        resp.username = user;

        if (baseUrl.isEmpty() || user.isEmpty() || pass.isEmpty()) {
            resp.ok = false;
            resp.error = "Recsee URL, 계정 ID, 비밀번호가 모두 필요합니다.";
            return resp;
        }

        try {
            RecseeConfig temp = new RecseeConfig();
            temp.enabled = true;
            temp.configured = true;
            temp.baseUrl = baseUrl;
            temp.username = user;
            temp.password = pass;
            temp.trustSelfSigned = trust;

            String summary = withSession(temp, client -> {
                List<RecseeSystemPairDto> pairs = loadSystemPairs(client);
                int totalMain = 0;
                int availMain = 0;
                for (RecseeSystemPairDto p : pairs) {
                    totalMain += p.mainUsed;
                    availMain += p.mainAvailable;
                }
                return "시스템 쌍 " + pairs.size() + "개 확인 (메인 사용 " + totalMain + " / 잔여 " + availMain + ")";
            });
            resp.ok = true;
            resp.summary = summary;
            auditService.recordSimple("CONNECT", "Recsee", "ConnectionTest", baseUrl, "", "", summary);
        } catch (Exception ex) {
            resp.ok = false;
            resp.error = ex.getMessage();
            auditService.recordSimple("ERROR", "Recsee", "ConnectionTest", baseUrl, "", "", ex.getMessage());
        }
        resp.elapsedSeconds = round2((System.nanoTime() - startNs) / 1_000_000_000.0);
        return resp;
    }

    public RecseeOverviewResponse getOverview() {
        long startNs = System.nanoTime();
        RecseeConfig cfg = loadConfig();
        RecseeOverviewResponse resp = new RecseeOverviewResponse();
        resp.configured = cfg.configured;
        resp.enabled = cfg.enabled;
        resp.baseUrl = cfg.baseUrl;

        if (!cfg.enabled || !cfg.configured) {
            resp.error = "Recsee 연동 설정이 완료되지 않았습니다. [연결 관리]에서 URL과 관리자 계정을 저장하세요.";
            return resp;
        }

        try {
            withSession(cfg, client -> {
                List<RecseeSystemPairDto> pairs = loadSystemPairs(client);
                Map<String, String> codeByName = buildSysCodeByNameMap(pairs);
                List<RecseeChannelDto> channels = loadChannels(client, codeByName);

                resp.systems = pairs;
                resp.channels = channels;
                resp.totalChannels = channels.size();
                resp.pairedChannels = buildPairedChannelView(channels);
                return null;
            });
        } catch (Exception ex) {
            resp.error = ex.getMessage();
        }
        resp.elapsedSeconds = round2((System.nanoTime() - startNs) / 1_000_000_000.0);
        return resp;
    }

    public RecseeOverlapResponse checkOverlap(RecseeOverlapRequest req) {
        RecseeConfig cfg = loadConfig();
        requireReady(cfg);
        if (req == null || req.items == null || req.items.isEmpty()) {
            throw new IllegalArgumentException("사전 검증할 내선/VOIP IP 항목이 없습니다.");
        }
        String sysCode = str(req.systemCode);
        if (sysCode.isEmpty()) {
            throw new IllegalArgumentException("녹취 메인 시스템 코드를 선택하세요.");
        }

        return withSession(cfg, client -> {
            List<RecseeSystemPairDto> pairs = loadSystemPairs(client);
            Map<String, String> codeByName = buildSysCodeByNameMap(pairs);
            Map<String, RecseeChannelDto> existingBySysExt = indexChannelsBySysExt(loadChannels(client, codeByName));
            String dualCode = req.includeDual ? resolveDualCode(sysCode, pairs) : "";

            RecseeOverlapResponse resp = new RecseeOverlapResponse();
            resp.systemCode = sysCode;
            resp.dualCode = dualCode;
            resp.ok = true;

            for (RecseeChannelItemInput item : req.items) {
                String ext = str(item.extNum);
                String ip = str(item.chIp);
                RecseeOverlapItemResult r = new RecseeOverlapItemResult();
                r.extNum = ext;
                r.chIp = ip;
                if (ext.isEmpty() || ip.isEmpty()) {
                    r.ok = false;
                    r.message = "내선번호와 VOIP IP가 모두 필요합니다.";
                    resp.ok = false;
                    resp.items.add(r);
                    continue;
                }
                RecseeChannelDto existingMain = existingBySysExt.get(sysCode.toUpperCase(Locale.ROOT) + "|" + ext);
                RecseeChannelDto existingDual = !dualCode.isEmpty()
                        ? existingBySysExt.get(dualCode.toUpperCase(Locale.ROOT) + "|" + ext)
                        : null;
                boolean canRepairDualOnly = !dualCode.isEmpty()
                        && existingMain != null
                        && existingDual == null
                        && ip.equals(existingMain.chIp);

                OverlapStatus mainSt = canRepairDualOnly
                        ? new OverlapStatus(true, "기등록(동일 IP)")
                        : callOverlap(client, sysCode, ext, ip);
                r.mainResult = canRepairDualOnly ? "기등록(동일 IP)" : (mainSt.ok ? "OK" : mainSt.message);

                OverlapStatus dualSt = new OverlapStatus(true, "");
                if (!dualCode.isEmpty()) {
                    dualSt = callOverlap(client, dualCode, ext, ip);
                    r.dualResult = dualSt.ok ? "OK" : dualSt.message;
                } else {
                    r.dualResult = "-";
                }

                r.ok = mainSt.ok && dualSt.ok;
                if (!r.ok) {
                    resp.ok = false;
                    List<String> msgs = new ArrayList<>();
                    if (!mainSt.ok) msgs.add(sysCode + ": " + mainSt.message);
                    if (!dualCode.isEmpty() && !dualSt.ok) msgs.add(dualCode + ": " + dualSt.message);
                    r.message = String.join(" / ", msgs);
                } else {
                    r.message = canRepairDualOnly ? "누락된 _dual 보완 등록 가능" : "등록 가능";
                }
                resp.items.add(r);
            }
            return resp;
        });
    }

    public MediaBatchActionResponse createChannels(RecseeCreateRequest req) {
        long startNs = System.nanoTime();
        RecseeConfig cfg = loadConfig();
        requireReady(cfg);
        if (req == null || req.items == null || req.items.isEmpty()) {
            throw new IllegalArgumentException("등록할 Recsee 채널 항목이 없습니다.");
        }
        String mainCode = str(req.systemCode);
        if (mainCode.isEmpty()) {
            throw new IllegalArgumentException("녹취 메인 시스템(REC_001 등)을 선택하세요.");
        }

        String recUse = strOr(req.recordingUse, "Y");
        String recType = strOr(req.recordingType, "I");
        String recMethod = strOr(req.recordingMethod, "T");
        String screenYn = strOr(req.screenYn, "N");

        MediaBatchActionResponse resp = new MediaBatchActionResponse();
        resp.action = "RECSEE_CREATE";

        withSession(cfg, client -> {
            List<RecseeSystemPairDto> pairs = loadSystemPairs(client);
            Map<String, String> codeByName = buildSysCodeByNameMap(pairs);
            Map<String, RecseeChannelDto> existingBySysExt = indexChannelsBySysExt(loadChannels(client, codeByName));

            String dualCode = req.includeDual ? resolveDualCode(mainCode, pairs) : "";
            resp.logs.add("[Recsee 채널 등록] 메인: " + mainCode
                    + (dualCode.isEmpty() ? " (단독)" : " + 이중화: " + dualCode)
                    + " / 대상 " + req.items.size() + "건");

            for (RecseeChannelItemInput item : req.items) {
                String ext = str(item.extNum);
                String ip = str(item.chIp);
                MediaBatchResultItem row = new MediaBatchResultItem();
                row.target = ext;
                row.subTarget = ip;

                if (ext.isEmpty() || ip.isEmpty()) {
                    row.status = "FAILED";
                    row.detail = "내선번호 또는 VOIP IP 누락";
                    resp.failedCount++;
                    resp.ok = false;
                    resp.results.add(row);
                    continue;
                }

                try {
                    RecseeChannelDto existingMain = existingBySysExt.get(mainCode.toUpperCase(Locale.ROOT) + "|" + ext);
                    RecseeChannelDto existingDual = !dualCode.isEmpty()
                            ? existingBySysExt.get(dualCode.toUpperCase(Locale.ROOT) + "|" + ext)
                            : null;
                    boolean mainSameAlreadyPresent = !dualCode.isEmpty()
                            && existingMain != null
                            && existingDual == null
                            && ip.equals(existingMain.chIp);

                    if (!mainSameAlreadyPresent) {
                        OverlapStatus mainCheck = callOverlap(client, mainCode, ext, ip);
                        if (!mainCheck.ok) {
                            row.status = "SKIPPED";
                            row.detail = mainCode + " 사전검증 거부: " + mainCheck.message;
                            resp.skippedCount++;
                            resp.logs.add("  [건너뜀] " + ext + " (" + ip + ") -> " + row.detail);
                            resp.results.add(row);
                            continue;
                        }
                    }

                    if (!dualCode.isEmpty()) {
                        OverlapStatus dualCheck = callOverlap(client, dualCode, ext, ip);
                        if (!dualCheck.ok) {
                            row.status = "SKIPPED";
                            row.detail = dualCode + " 이중화 사전검증 거부: " + dualCheck.message;
                            resp.skippedCount++;
                            resp.logs.add("  [건너뜀] " + ext + " (" + ip + ") -> " + row.detail);
                            resp.results.add(row);
                            continue;
                        }
                    }

                    if (!mainSameAlreadyPresent) {
                        callChannelCreateWithRetry(client, mainCode, ext, ip, recUse, recType, recMethod, screenYn);
                    }
                    if (!dualCode.isEmpty()) {
                        callChannelCreateWithRetry(client, dualCode, ext, ip, recUse, recType, recMethod, screenYn);
                    }

                    row.status = "CREATED";
                    if (mainSameAlreadyPresent) {
                        row.detail = mainCode + " 기등록 확인 → 누락된 " + dualCode + "(_dual) 보완 등록 완료";
                    } else {
                        row.detail = dualCode.isEmpty()
                                ? (mainCode + " 등록 완료")
                                : (mainCode + " + " + dualCode + " 페어 등록 완료");
                    }
                    resp.successCount++;
                    resp.logs.add("  [등록 완료] 내선 " + ext + " (" + ip + ") -> " + row.detail);
                    auditService.recordSimple("CREATE", "Recsee", "ChannelPair", ext, "", mainCode + (dualCode.isEmpty() ? "" : "+" + dualCode),
                            "IP=" + ip + " (" + row.detail + ")");
                } catch (Exception ex) {
                    row.status = "FAILED";
                    row.detail = ex.getMessage();
                    resp.failedCount++;
                    resp.ok = false;
                    resp.logs.add("  [등록 실패] " + ext + " -> " + ex.getMessage());
                    auditService.recordSimple("ERROR", "Recsee", "ChannelPair", ext, "", mainCode, ex.getMessage());
                }
                resp.results.add(row);
            }
            return null;
        });

        resp.elapsedSeconds = round2((System.nanoTime() - startNs) / 1_000_000_000.0);
        return resp;
    }

    public MediaBatchActionResponse modifyChannel(RecseeModifyRequest req) {
        long startNs = System.nanoTime();
        RecseeConfig cfg = loadConfig();
        requireReady(cfg);
        if (req == null || str(req.extNum).isEmpty() || str(req.chIp).isEmpty()) {
            throw new IllegalArgumentException("수정할 내선번호와 VOIP IP가 필요합니다.");
        }

        MediaBatchActionResponse resp = new MediaBatchActionResponse();
        resp.action = "RECSEE_MODIFY";

        withSession(cfg, client -> {
            List<RecseeSystemPairDto> pairs = loadSystemPairs(client);
            Map<String, String> codeByName = buildSysCodeByNameMap(pairs);
            List<RecseeChannelDto> all = loadChannels(client, codeByName);

            String targetExt = str(req.extNum);
            String reqChNum = str(req.chNum);
            String reqSys = str(req.systemCode);
            String reqOldSys = strOr(req.oldSysCode, reqSys);

            RecseeChannelDto primaryLive = null;
            for (RecseeChannelDto ch : all) {
                boolean chMatch = !reqChNum.isEmpty() && ch.chNum.equals(reqChNum);
                boolean sysMatch = (!reqOldSys.isEmpty() && (ch.sysCode.equalsIgnoreCase(reqOldSys) || ch.sysName.equalsIgnoreCase(reqOldSys)))
                        || (!reqSys.isEmpty() && (ch.sysCode.equalsIgnoreCase(reqSys) || ch.sysName.equalsIgnoreCase(reqSys)));
                if (chMatch && sysMatch) {
                    primaryLive = ch;
                    break;
                }
            }
            if (primaryLive == null) {
                for (RecseeChannelDto ch : all) {
                    if (!ch.isDual && ch.extNum.equals(targetExt)) {
                        primaryLive = ch;
                        break;
                    }
                }
            }
            if (primaryLive == null) {
                for (RecseeChannelDto ch : all) {
                    if (ch.extNum.equals(targetExt)) {
                        primaryLive = ch;
                        break;
                    }
                }
            }
            if (primaryLive == null) {
                throw new IllegalStateException("수정 대상 Recsee 채널을 찾지 못했습니다: ext=" + targetExt);
            }

            String newSysCode = !reqSys.isEmpty() ? codeByName.getOrDefault(reqSys, reqSys) : primaryLive.sysCode;
            String newSysName = resolveSysName(newSysCode, pairs, primaryLive.sysName);
            String oldSysName = !primaryLive.sysName.isEmpty() ? primaryLive.sysName : primaryLive.sysCode;

            callChannelModifyWithFallback(
                    client,
                    primaryLive,
                    newSysCode,
                    newSysName,
                    oldSysName,
                    targetExt,
                    str(req.chIp),
                    strOr(req.recYn, primaryLive.recYn),
                    strOr(req.recType, primaryLive.recType),
                    strOr(req.recKind, primaryLive.recKind),
                    strOr(req.screenYn, primaryLive.screenYn),
                    codeByName);

            MediaBatchResultItem item = new MediaBatchResultItem();
            item.target = targetExt;
            item.subTarget = newSysName + " CH#" + primaryLive.chNum;
            item.status = "UPDATED";
            item.detail = "IP=" + str(req.chIp);
            resp.results.add(item);
            resp.successCount++;
            resp.logs.add("[수정 완료] " + targetExt + " (" + item.subTarget + ")");

            if (req.syncDual) {
                boolean lookingForDual = !primaryLive.isDual;
                String pairTargetCode = lookingForDual
                        ? resolveDualCode(newSysCode, pairs)
                        : resolveMainCode(newSysCode, pairs);
                for (RecseeChannelDto ch : all) {
                    if (ch.isDual == lookingForDual
                            && ch.extNum.equals(targetExt)
                            && isSamePairSystem(ch, primaryLive.sysCode, primaryLive.sysName, pairs)) {
                        String dCode = !pairTargetCode.isEmpty() ? pairTargetCode : ch.sysCode;
                        String dName = resolveSysName(dCode, pairs, ch.sysName);
                        String dOldName = !ch.sysName.isEmpty() ? ch.sysName : ch.sysCode;
                        callChannelModifyWithFallback(
                                client,
                                ch,
                                dCode,
                                dName,
                                dOldName,
                                targetExt,
                                str(req.chIp),
                                strOr(req.recYn, ch.recYn),
                                strOr(req.recType, ch.recType),
                                strOr(req.recKind, ch.recKind),
                                strOr(req.screenYn, ch.screenYn),
                                codeByName);
                        MediaBatchResultItem dItem = new MediaBatchResultItem();
                        dItem.target = targetExt;
                        dItem.subTarget = dName + " CH#" + ch.chNum;
                        dItem.status = "UPDATED";
                        dItem.detail = "이중화 동기화 IP=" + str(req.chIp);
                        resp.results.add(dItem);
                        resp.successCount++;
                        resp.logs.add("[이중화 수정 완료] " + targetExt + " (" + dItem.subTarget + ")");
                    }
                }
            }
            auditService.recordSimple("UPDATE", "Recsee", "Channel", targetExt, "", newSysName,
                    "IP=" + str(req.chIp) + ", syncDual=" + req.syncDual);
            return null;
        });

        resp.elapsedSeconds = round2((System.nanoTime() - startNs) / 1_000_000_000.0);
        return resp;
    }

    public MediaBatchActionResponse deleteChannels(RecseeDeleteRequest req) {
        long startNs = System.nanoTime();
        RecseeConfig cfg = loadConfig();
        requireReady(cfg);
        if (req == null || req.items == null || req.items.isEmpty()) {
            throw new IllegalArgumentException("삭제할 Recsee 채널 대상이 없습니다.");
        }

        MediaBatchActionResponse resp = new MediaBatchActionResponse();
        resp.action = "RECSEE_DELETE";

        withSession(cfg, client -> {
            List<RecseeSystemPairDto> pairs = loadSystemPairs(client);
            Map<String, String> codeByName = buildSysCodeByNameMap(pairs);
            List<RecseeChannelDto> liveChannels = loadChannels(client, codeByName);

            Map<String, RecseeChannelDto> uniqueDeletes = new LinkedHashMap<>();
            for (RecseeDeleteTarget t : req.items) {
                if (t == null) continue;
                String ext = str(t.extNum);
                String chNum = str(t.chNum);
                String sysCode = str(t.sysCode);
                String sysName = str(t.sysName);

                boolean matchedAny = false;
                boolean hasSysFilter = !sysCode.isEmpty() || !sysName.isEmpty();
                for (RecseeChannelDto live : liveChannels) {
                    boolean matchesTarget = false;
                    if (!ext.isEmpty() && live.extNum.equals(ext)) {
                        if (!hasSysFilter && chNum.isEmpty()) {
                            matchesTarget = true;
                        } else if (hasSysFilter && t.includeDual) {
                            matchesTarget = isSamePairSystem(live, sysCode, sysName, pairs);
                        } else {
                            boolean exactSys = (!sysCode.isEmpty() && live.sysCode.equalsIgnoreCase(sysCode))
                                    || (!sysName.isEmpty() && live.sysName.equalsIgnoreCase(sysName));
                            matchesTarget = exactSys && (chNum.isEmpty() || live.chNum.equals(chNum));
                        }
                    } else if (ext.isEmpty() && !chNum.isEmpty() && live.chNum.equals(chNum)
                            && ((!sysCode.isEmpty() && live.sysCode.equalsIgnoreCase(sysCode))
                                || (!sysName.isEmpty() && live.sysName.equalsIgnoreCase(sysName)))) {
                        matchesTarget = true;
                    }
                    if (matchesTarget) {
                        matchedAny = true;
                        uniqueDeletes.put(live.sysName + "|" + live.chNum, live);
                    }
                }
                if (!matchedAny) {
                    MediaBatchResultItem sk = new MediaBatchResultItem();
                    sk.target = !ext.isEmpty() ? ext : chNum;
                    sk.subTarget = !sysName.isEmpty() ? sysName : sysCode;
                    sk.status = "SKIPPED";
                    sk.detail = "Recsee에 존재하지 않음";
                    resp.skippedCount++;
                    resp.results.add(sk);
                }
            }

            if (uniqueDeletes.isEmpty()) {
                resp.logs.add("[Recsee 삭제] 실제 존재하는 삭제 대상 없음 (모두 건너뜀)");
                return null;
            }

            // Order deletions by extension pair (Main then _dual) and execute one channel per
            // channel_generation_proc.do call. Recsee trips its own "server is working" reload lock
            // after deleting the first entry in a multi-item chList, so per-channel execution with
            // adaptive lock waiting guarantees complete bulk deletion without partial 20s aborts.
            Map<String, List<RecseeChannelDto>> byExtPair = new LinkedHashMap<>();
            for (RecseeChannelDto ch : uniqueDeletes.values()) {
                String baseKey = !ch.extNum.isEmpty() ? ch.extNum : (ch.sysName + "|" + ch.chNum);
                byExtPair.computeIfAbsent(baseKey, k -> new ArrayList<>()).add(ch);
            }
            List<RecseeChannelDto> orderedDeletes = new ArrayList<>();
            for (List<RecseeChannelDto> group : byExtPair.values()) {
                group.sort((a, b) -> Boolean.compare(a.isDual, b.isDual));
                orderedDeletes.addAll(group);
            }

            for (RecseeChannelDto ch : orderedDeletes) {
                String sysKey = !ch.sysName.isEmpty() ? ch.sysName : ch.sysCode;
                try {
                    callChannelDeleteSingle(client, ch.chNum, sysKey);
                    recordChannelDeleted(resp, ch);
                } catch (Exception ex) {
                    // Verify live channel_list.xml: Recsee occasionally returns an error even after DB removal.
                    boolean verifiedGone = false;
                    try {
                        List<RecseeChannelDto> afterChannels = loadChannels(client, codeByName);
                        String key = sysKey.toLowerCase(Locale.ROOT) + "|" + ch.chNum;
                        boolean stillPresent = false;
                        for (RecseeChannelDto alive : afterChannels) {
                            String aSys = !alive.sysName.isEmpty() ? alive.sysName : alive.sysCode;
                            if (key.equals(aSys.toLowerCase(Locale.ROOT) + "|" + alive.chNum)) {
                                stillPresent = true;
                                break;
                            }
                        }
                        verifiedGone = !stillPresent;
                    } catch (Exception ignored) {
                    }

                    if (verifiedGone) {
                        recordChannelDeleted(resp, ch);
                    } else {
                        resp.ok = false;
                        MediaBatchResultItem fail = new MediaBatchResultItem();
                        fail.target = ch.extNum;
                        fail.subTarget = sysKey + " CH#" + ch.chNum;
                        fail.status = "FAILED";
                        fail.detail = ex.getMessage();
                        resp.results.add(fail);
                        resp.failedCount++;
                        resp.logs.add("  [삭제 실패] 내선 " + ch.extNum + " (" + fail.subTarget + ") -> " + ex.getMessage());
                        auditService.recordSimple("ERROR", "Recsee", "ChannelDelete", ch.chNum, "",
                                sysKey, ex.getMessage());
                    }
                }
            }
            return null;
        });

        resp.elapsedSeconds = round2((System.nanoTime() - startNs) / 1_000_000_000.0);
        return resp;
    }

    private void recordChannelDeleted(MediaBatchActionResponse resp, RecseeChannelDto ch) {
        MediaBatchResultItem ok = new MediaBatchResultItem();
        ok.target = ch.extNum;
        ok.subTarget = ch.sysName + " CH#" + ch.chNum;
        ok.status = "DELETED";
        ok.detail = "IP=" + ch.chIp;
        resp.results.add(ok);
        resp.successCount++;
        resp.logs.add("  [삭제 완료] 내선 " + ch.extNum + " (" + ok.subTarget + ", IP=" + ch.chIp + ")");
        auditService.recordSimple("DELETE", "Recsee", "Channel", ch.extNum, "", ch.sysName,
                "CH#" + ch.chNum + ", IP=" + ch.chIp);
    }

    public List<RecseeChannelDto> findChannelsByExts(CollectionWrapper exts) {
        if (exts == null || exts.items.isEmpty()) return new ArrayList<>();
        RecseeConfig cfg = loadConfig();
        if (!cfg.enabled || !cfg.configured) return new ArrayList<>();
        Set<String> targetSet = new LinkedHashSet<>(exts.items);
        return withSession(cfg, client -> {
            List<RecseeSystemPairDto> pairs = loadSystemPairs(client);
            List<RecseeChannelDto> all = loadChannels(client, buildSysCodeByNameMap(pairs));
            List<RecseeChannelDto> matched = new ArrayList<>();
            for (RecseeChannelDto ch : all) {
                if (targetSet.contains(ch.extNum)) {
                    matched.add(ch);
                }
            }
            return matched;
        });
    }

    public static class CollectionWrapper {
        public final List<String> items;

        public CollectionWrapper(List<String> items) {
            this.items = items != null ? items : new ArrayList<>();
        }
    }

    // ==================== Recsee Protocol Internals ====================

    @FunctionalInterface
    private interface SessionAction<T> {
        T apply(SessionClient client) throws Exception;
    }

    private <T> T withSession(RecseeConfig cfg, SessionAction<T> fn) {
        SessionClient client = new SessionClient(cfg.baseUrl, cfg.trustSelfSigned);
        try {
            HttpResult page = client.get("/");
            if (page.statusCode >= 400) {
                throw new IllegalStateException("Recsee 로그인 페이지 접속 실패 (HTTP " + page.statusCode + ")");
            }
            String modulus = extractInputValue(page.body, "RSAModulus");
            String exponent = extractInputValue(page.body, "RSAExponent");
            if (modulus.isEmpty() || exponent.isEmpty()) {
                throw new IllegalStateException("Recsee 로그인 페이지에서 RSA 공개키를 추출할 수 없습니다.");
            }

            Map<String, String> loginParams = new LinkedHashMap<>();
            loginParams.put("userId", PortalSecretService.rsaEncryptHex(modulus, exponent, cfg.username));
            loginParams.put("userPw", PortalSecretService.rsaEncryptHex(modulus, exponent, cfg.password));
            loginParams.put("unqLang", "ko");

            HttpResult loginRes = client.postForm("/login/loginChk.do", loginParams);
            JsonNode loginJson = loginRes.asJson();
            if (!"Y".equalsIgnoreCase(loginJson.path("success").asText(""))) {
                String err = loginJson.path("result").asText("");
                throw new IllegalStateException("Recsee 인증 실패: " + (err.isEmpty() ? loginRes.previewBody() : err));
            }
            return fn.apply(client);
        } catch (RuntimeException ex) {
            throw ex;
        } catch (Exception ex) {
            throw new IllegalStateException("Recsee API 실행 실패: " + ex.getMessage(), ex);
        } finally {
            try {
                client.get("/login/logout.do");
            } catch (Exception ignored) {
            }
        }
    }

    private List<RecseeSystemPairDto> loadSystemPairs(SessionClient client) {
        HttpResult licRes = client.get("/channelLicence.do");
        JsonNode licRoot = licRes.asJson();
        JsonNode resData = licRoot.path("resData");

        Map<String, SysLicInfo> infoByCode = new LinkedHashMap<>();
        if (resData.isObject()) {
            Iterator<Map.Entry<String, JsonNode>> fields = resData.fields();
            while (fields.hasNext()) {
                Map.Entry<String, JsonNode> e = fields.next();
                JsonNode val = e.getValue();
                SysLicInfo info = new SysLicInfo();
                info.code = strOr(val.path("sysId").asText(""), e.getKey());
                info.name = val.path("sysName").asText(info.code);
                info.license = parseIntSafe(val.path("sysLicence").asText("0"), val.path("sysLicence").asInt(0));
                info.used = fetchUsageCount(client, info.code);
                infoByCode.put(info.code, info);
            }
        }

        // Fallback via selectOption.do if channelLicence structure differed
        if (infoByCode.isEmpty()) {
            Map<String, String> optParams = new LinkedHashMap<>();
            optParams.put("comboType", "system");
            JsonNode optRoot = client.postForm("/selectOption.do", optParams).asJson();
            JsonNode dataArr = optRoot.path("resData").path("optionResult");
            if (dataArr.isArray()) {
                for (JsonNode n : dataArr) {
                    String code = n.path("optionValue").asText("");
                    String name = n.path("optionText").asText(code);
                    if (!code.isEmpty()) {
                        SysLicInfo info = new SysLicInfo();
                        info.code = code;
                        info.name = name;
                        info.license = 1000;
                        info.used = fetchUsageCount(client, code);
                        infoByCode.put(code, info);
                    }
                }
            }
        }

        Map<String, SysLicInfo> dualByName = new HashMap<>();
        List<SysLicInfo> mains = new ArrayList<>();
        for (SysLicInfo s : infoByCode.values()) {
            if (s.name.toLowerCase(Locale.ROOT).endsWith("_dual") || s.code.toUpperCase(Locale.ROOT).startsWith("B")) {
                dualByName.put(s.name.toLowerCase(Locale.ROOT), s);
            } else {
                mains.add(s);
            }
        }
        mains.sort(Comparator.comparing(s -> s.code));

        List<RecseeSystemPairDto> pairs = new ArrayList<>();
        RecseeSystemPairDto best = null;
        for (SysLicInfo m : mains) {
            RecseeSystemPairDto pair = new RecseeSystemPairDto();
            pair.mainCode = m.code;
            pair.mainName = m.name;
            pair.mainLicense = m.license;
            pair.mainUsed = m.used;
            pair.mainAvailable = Math.max(0, m.license - m.used);

            SysLicInfo d = dualByName.get((m.name + "_dual").toLowerCase(Locale.ROOT));
            if (d == null && m.code.length() > 1 && m.code.toUpperCase(Locale.ROOT).startsWith("A")) {
                d = infoByCode.get("B" + m.code.substring(1));
            }
            if (d != null) {
                pair.dualCode = d.code;
                pair.dualName = d.name;
                pair.dualLicense = d.license;
                pair.dualUsed = d.used;
                pair.dualAvailable = Math.max(0, d.license - d.used);
                pair.minAvailable = Math.min(pair.mainAvailable, pair.dualAvailable);
            } else {
                pair.minAvailable = pair.mainAvailable;
            }
            if (pair.minAvailable > 0 && (best == null || pair.minAvailable > best.minAvailable)) {
                best = pair;
            }
            pairs.add(pair);
        }
        if (best != null) {
            best.recommended = true;
        }
        return pairs;
    }

    private int fetchUsageCount(SessionClient client, String sysCode) {
        try {
            HttpResult res = client.get("/channelUsage.do?sysCode=" + sysCode);
            JsonNode root = res.asJson();
            String raw = root.path("result").asText("");
            return parseIntSafe(raw, root.path("result").asInt(0));
        } catch (Exception ex) {
            return 0;
        }
    }

    private List<RecseeChannelDto> loadChannels(SessionClient client, Map<String, String> codeByName) {
        HttpResult xmlRes = client.get("/channel_list.xml");
        if (xmlRes.statusCode >= 400) {
            throw new IllegalStateException("Recsee channel_list.xml 조회 실패 (HTTP " + xmlRes.statusCode + ")");
        }
        String xml = xmlRes.body.trim();
        List<RecseeChannelDto> out = new ArrayList<>();
        if (xml.isEmpty() || !xml.contains("<row")) {
            return out;
        }

        Document doc = MediaHttpSupport.parseXmlSecure(xml);
        Map<String, Integer> colMap = resolveXmlColumnIndices(doc);
        NodeList rows = doc.getElementsByTagName("row");
        for (int i = 0; i < rows.getLength(); i++) {
            Element rowEl = (Element) rows.item(i);
            NodeList cells = rowEl.getElementsByTagName("cell");
            if (cells.getLength() < 5) continue;

            RecseeChannelDto dto = new RecseeChannelDto();
            dto.chNum = cellText(cells, colMap.getOrDefault("chNum", 1));
            String sysVal = cellText(cells, colMap.getOrDefault("sysName", 2));
            dto.sysName = sysVal;
            dto.sysCode = codeByName.getOrDefault(sysVal, sysVal);
            dto.extNum = cellText(cells, colMap.getOrDefault("extNum", 3));
            dto.chIp = cellText(cells, colMap.getOrDefault("chIp", 4));
            dto.recYn = strOr(cellText(cells, colMap.getOrDefault("recYn", 5)), "Y");
            dto.recType = strOr(cellText(cells, colMap.getOrDefault("recType", 6)), "I");
            dto.recKind = strOr(cellText(cells, colMap.getOrDefault("recKind", 7)), "T");
            dto.screenYn = strOr(cellText(cells, colMap.getOrDefault("screenYn", 8)), "N");
            dto.isDual = dto.sysName.toLowerCase(Locale.ROOT).endsWith("_dual")
                    || dto.sysCode.toUpperCase(Locale.ROOT).startsWith("B");
            if (!dto.chNum.isEmpty() || !dto.extNum.isEmpty()) {
                out.add(dto);
            }
        }
        return out;
    }

    private static Map<String, Integer> resolveXmlColumnIndices(Document doc) {
        Map<String, Integer> map = new HashMap<>();
        NodeList cols = doc.getElementsByTagName("column");
        for (int i = 0; i < cols.getLength(); i++) {
            Element col = (Element) cols.item(i);
            String id = col.getAttribute("id").trim();
            if ("chNum".equalsIgnoreCase(id)) map.put("chNum", i);
            else if ("sysCode".equalsIgnoreCase(id) || "sysName".equalsIgnoreCase(id)) map.put("sysName", i);
            else if ("extNum".equalsIgnoreCase(id) || "sExtNum".equalsIgnoreCase(id)) map.put("extNum", i);
            else if ("chIp".equalsIgnoreCase(id) || "ipNum".equalsIgnoreCase(id)) map.put("chIp", i);
            else if ("recYn".equalsIgnoreCase(id) || "recordingUse".equalsIgnoreCase(id)) map.put("recYn", i);
            else if ("recType".equalsIgnoreCase(id) || "recordingType".equalsIgnoreCase(id)) map.put("recType", i);
            else if ("recKind".equalsIgnoreCase(id) || "recordingMethod".equalsIgnoreCase(id)) map.put("recKind", i);
            else if ("screenYn".equalsIgnoreCase(id)) map.put("screenYn", i);
        }
        return map;
    }

    private static List<RecseeChannelPairDto> buildPairedChannelView(List<RecseeChannelDto> channels) {
        Map<String, RecseeChannelPairDto> byKey = new LinkedHashMap<>();
        for (RecseeChannelDto ch : channels) {
            String baseSys = ch.sysName.replaceFirst("(?i)_dual$", "");
            String key = !ch.extNum.isEmpty()
                    ? (ch.extNum + "|" + baseSys.toLowerCase(Locale.ROOT))
                    : (ch.sysName + "#" + ch.chNum);
            RecseeChannelPairDto p = byKey.computeIfAbsent(key, k -> {
                RecseeChannelPairDto item = new RecseeChannelPairDto();
                item.extNum = ch.extNum;
                item.chIp = ch.chIp;
                return item;
            });
            if (p.chIp.isEmpty() && !ch.chIp.isEmpty()) p.chIp = ch.chIp;
            if (ch.isDual) {
                p.dual = ch;
            } else {
                p.main = ch;
            }
            p.paired = (p.main != null && p.dual != null);
        }
        return new ArrayList<>(byKey.values());
    }

    private OverlapStatus callOverlap(SessionClient client, String systemCode, String ext, String ip) {
        Map<String, String> params = new LinkedHashMap<>();
        params.put("systemCode", systemCode);
        params.put("extNumber", ext);
        params.put("IpNumber", ip);
        JsonNode root = client.postForm("/channelOverlap.do", params).asJson();
        if ("Y".equalsIgnoreCase(root.path("success").asText(""))) {
            return new OverlapStatus(true, "OK");
        }
        String res = root.path("result").asText("중복/라이선스 초과");
        return new OverlapStatus(false, res);
    }

    private void callChannelCreateWithRetry(
            SessionClient client,
            String systemCode,
            String ext,
            String ip,
            String recUse,
            String recType,
            String recMethod,
            String screenYn) {
        Map<String, String> params = new LinkedHashMap<>();
        params.put("systemCode", systemCode);
        params.put("recordingUse", recUse);
        params.put("recordingType", recType);
        params.put("recordingMethod", recMethod);
        params.put("screenYn", screenYn);
        params.put("method", "2");
        params.put("sExtNum", ext);
        params.put("chIp", ip);
        postChannelProcWithRetry(client, "등록 (" + systemCode + ", " + ext + ")", params);
    }

    private void callChannelModifyWithFallback(
            SessionClient client,
            RecseeChannelDto live,
            String newSysCode,
            String newSysName,
            String oldSysName,
            String extNum,
            String chIp,
            String recYn,
            String recType,
            String recKind,
            String screenYn,
            Map<String, String> codeByName) {
        // Primary: mirror Recsee channel_manage.js active inline edit (lines 140-147),
        // which sends sysName for systemCode/oldSysCode and only the modified columns.
        Map<String, String> inlineParams = new LinkedHashMap<>();
        inlineParams.put("chNum", live.chNum);
        inlineParams.put("systemCode", newSysName);
        inlineParams.put("oldSysCode", oldSysName);
        inlineParams.put("method", "modify");
        inlineParams.put("chIp", chIp);
        if (!extNum.equals(live.extNum)) {
            inlineParams.put("extNum", extNum);
        }
        if (!recYn.equals(live.recYn)) {
            inlineParams.put("recYn", recYn);
        }
        if (!screenYn.equals(live.screenYn)) {
            inlineParams.put("screenYn", screenYn);
        }
        try {
            postChannelProcWithRetry(client, "수정 (" + newSysName + " CH#" + live.chNum + ")", inlineParams);
            return;
        } catch (RuntimeException primaryEx) {
            // Fallback: mirror legacy onChannelModifyProc (lines 781-793) with sysCode + swapped recType/recKind
            Map<String, String> fullParams = new LinkedHashMap<>();
            fullParams.put("method", "modify");
            fullParams.put("chNum", live.chNum);
            fullParams.put("systemCode", newSysCode);
            fullParams.put("oldSysCode", oldSysName);
            fullParams.put("extNum", extNum);
            fullParams.put("chIp", chIp);
            fullParams.put("recYn", strOr(recYn, "Y"));
            fullParams.put("recType", strOr(recKind, "T"));
            fullParams.put("recKind", strOr(recType, "I"));
            fullParams.put("screenYn", strOr(screenYn, "N"));
            try {
                postChannelProcWithRetry(client, "수정 (" + newSysCode + " CH#" + live.chNum + ")", fullParams);
                return;
            } catch (RuntimeException fallbackEx) {
                // Verify live channel_list.xml in case Recsee applied the IP update despite returning an error
                try {
                    List<RecseeChannelDto> after = loadChannels(client, codeByName);
                    for (RecseeChannelDto cur : after) {
                        boolean sameSys = cur.sysName.equalsIgnoreCase(newSysName)
                                || cur.sysCode.equalsIgnoreCase(newSysCode);
                        if (sameSys && cur.chNum.equals(live.chNum) && chIp.equals(cur.chIp)) {
                            return;
                        }
                    }
                } catch (Exception ignored) {
                }
                throw primaryEx;
            }
        }
    }

    private void callChannelDeleteSingle(SessionClient client, String chNum, String sysKey) {
        Map<String, String> params = new LinkedHashMap<>();
        params.put("method", "delete");
        params.put("chList", chNum);
        params.put("sysList", sysKey);
        postChannelProcWithRetry(client, "삭제 (" + sysKey + " CH#" + chNum + ")", params);
    }

    /**
     * Serializes Recsee channel_generation_proc.do calls with lightweight ready spacing (350ms)
     * and adaptive polling (900ms~1200ms up to 45s per operation) when Recsee reports its
     * recorder reload lock ({success:"N", resData:{msg:"server is working"}}).
     */
    private void postChannelProcWithRetry(SessionClient client, String opLabel, Map<String, String> params) {
        synchronized (procLock) {
            RuntimeException lastFailure = null;
            int errorAttempts = 0;
            int busyAttempts = 0;
            long startedWaitMs = System.currentTimeMillis();

            while (true) {
                long sinceLast = System.currentTimeMillis() - lastProcFinishedAtMs;
                long requiredGap = busyAttempts > 0
                        ? (busyAttempts <= 10 ? PROC_BUSY_RETRY_MS : 1200L)
                        : (errorAttempts > 0 ? PROC_ERROR_RETRY_MS : PROC_MIN_GAP_MS);
                if (lastProcFinishedAtMs > 0L && sinceLast < requiredGap) {
                    sleepQuiet(requiredGap - sinceLast);
                }

                boolean serverBusy = false;
                try {
                    HttpResult res = client.postForm("/channel_generation_proc.do", params);
                    JsonNode json = res.asJson();
                    if ("Y".equalsIgnoreCase(json.path("success").asText(""))) {
                        return;
                    }
                    String resText = json.path("result").asText("");
                    String dataMsg = json.path("resData").path("msg").asText("");
                    String dataReason = json.path("resData").path("reason").asText("");
                    boolean explicitNonWorkingMsg = !dataMsg.isEmpty() && !"server is working".equalsIgnoreCase(dataMsg);
                    serverBusy = "server is working".equalsIgnoreCase(dataMsg)
                            || "server is working".equalsIgnoreCase(resText)
                            || (!explicitNonWorkingMsg && "0".equals(resText) && busyAttempts < 6);
                    String detail = !dataMsg.isEmpty() ? dataMsg : (!resText.isEmpty() ? resText : res.previewBody());
                    if (!dataReason.isEmpty() && !detail.contains(dataReason)) {
                        detail = detail + " (" + dataReason + ")";
                    }
                    lastFailure = new IllegalStateException("Recsee " + opLabel + " 실패: " + detail);
                } catch (RuntimeException ex) {
                    lastFailure = ex;
                } finally {
                    lastProcFinishedAtMs = System.currentTimeMillis();
                }

                if (serverBusy) {
                    busyAttempts++;
                    if (System.currentTimeMillis() - startedWaitMs >= PROC_BUSY_MAX_WAIT_MS) {
                        break;
                    }
                } else {
                    errorAttempts++;
                    if (errorAttempts >= PROC_ERROR_MAX_ATTEMPTS) {
                        break;
                    }
                }
            }
            if (lastFailure != null) {
                throw lastFailure;
            }
        }
    }

    private static void sleepQuiet(long ms) {
        if (ms <= 0L) return;
        try {
            Thread.sleep(ms);
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
        }
    }

    private static boolean isSamePairSystem(
            RecseeChannelDto live, String sysCode, String sysName, List<RecseeSystemPairDto> pairs) {
        String target = !str(sysCode).isEmpty() ? str(sysCode) : str(sysName);
        if (target.isEmpty()) return true;
        String tLower = target.toLowerCase(Locale.ROOT);
        for (RecseeSystemPairDto p : pairs) {
            if (p.mainCode.equalsIgnoreCase(target)
                    || p.mainName.equalsIgnoreCase(target)
                    || p.dualCode.equalsIgnoreCase(target)
                    || p.dualName.equalsIgnoreCase(target)) {
                return live.sysCode.equalsIgnoreCase(p.mainCode)
                        || live.sysCode.equalsIgnoreCase(p.dualCode)
                        || live.sysName.equalsIgnoreCase(p.mainName)
                        || live.sysName.equalsIgnoreCase(p.dualName);
            }
        }
        String baseName = target.replaceFirst("(?i)_dual$", "");
        return live.sysName.equalsIgnoreCase(baseName)
                || live.sysName.equalsIgnoreCase(baseName + "_dual")
                || live.sysCode.equalsIgnoreCase(target)
                || (tLower.startsWith("a") && live.sysCode.equalsIgnoreCase("b" + target.substring(1)))
                || (tLower.startsWith("b") && live.sysCode.equalsIgnoreCase("a" + target.substring(1)));
    }

    private static Map<String, String> buildSysCodeByNameMap(List<RecseeSystemPairDto> pairs) {
        Map<String, String> map = new HashMap<>();
        for (RecseeSystemPairDto p : pairs) {
            if (!p.mainName.isEmpty()) map.put(p.mainName, p.mainCode);
            if (!p.dualName.isEmpty()) map.put(p.dualName, p.dualCode);
            map.put(p.mainCode, p.mainCode);
            if (!p.dualCode.isEmpty()) map.put(p.dualCode, p.dualCode);
        }
        return map;
    }

    private static Map<String, RecseeChannelDto> indexChannelsBySysExt(List<RecseeChannelDto> channels) {
        Map<String, RecseeChannelDto> bySysExt = new HashMap<>();
        for (RecseeChannelDto ch : channels) {
            if (!ch.sysCode.isEmpty() && !ch.extNum.isEmpty()) {
                bySysExt.put(ch.sysCode.toUpperCase(Locale.ROOT) + "|" + ch.extNum, ch);
            }
        }
        return bySysExt;
    }

    private static String resolveDualCode(String mainCodeOrName, List<RecseeSystemPairDto> pairs) {
        for (RecseeSystemPairDto p : pairs) {
            if (p.mainCode.equalsIgnoreCase(mainCodeOrName) || p.mainName.equalsIgnoreCase(mainCodeOrName)) {
                return p.dualCode;
            }
        }
        String up = mainCodeOrName.toUpperCase(Locale.ROOT);
        if (up.startsWith("A") && up.length() > 1) {
            return "B" + up.substring(1);
        }
        return "";
    }

    private static String resolveMainCode(String dualCodeOrName, List<RecseeSystemPairDto> pairs) {
        for (RecseeSystemPairDto p : pairs) {
            if (p.dualCode.equalsIgnoreCase(dualCodeOrName) || p.dualName.equalsIgnoreCase(dualCodeOrName)) {
                return p.mainCode;
            }
        }
        String up = dualCodeOrName.toUpperCase(Locale.ROOT);
        if (up.startsWith("B") && up.length() > 1) {
            return "A" + up.substring(1);
        }
        return "";
    }

    private static String resolveSysName(String codeOrName, List<RecseeSystemPairDto> pairs, String fallback) {
        for (RecseeSystemPairDto p : pairs) {
            if (p.mainCode.equalsIgnoreCase(codeOrName) || p.mainName.equalsIgnoreCase(codeOrName)) {
                return !p.mainName.isEmpty() ? p.mainName : codeOrName;
            }
            if (p.dualCode.equalsIgnoreCase(codeOrName) || p.dualName.equalsIgnoreCase(codeOrName)) {
                return !p.dualName.isEmpty() ? p.dualName : codeOrName;
            }
        }
        return !str(fallback).isEmpty() ? fallback : codeOrName;
    }

    private static String extractInputValue(String html, String targetId) {
        if (html == null) return "";
        Matcher tagMatcher = INPUT_TAG_PATTERN.matcher(html);
        while (tagMatcher.find()) {
            String tag = tagMatcher.group();
            Matcher idM = ATTR_ID_PATTERN.matcher(tag);
            if (idM.find() && targetId.equalsIgnoreCase(idM.group(1))) {
                Matcher valM = ATTR_VAL_PATTERN.matcher(tag);
                if (valM.find()) {
                    return valM.group(1).trim();
                }
            }
        }
        return "";
    }

    private static String cellText(NodeList cells, int idx) {
        if (idx < 0 || idx >= cells.getLength()) return "";
        String t = cells.item(idx).getTextContent();
        return t != null ? t.trim() : "";
    }

    private static void requireReady(RecseeConfig cfg) {
        if (!cfg.enabled || !cfg.configured) {
            throw new IllegalStateException("Recsee 연동 설정이 완료되지 않았습니다. [연결 관리]에서 설정하세요.");
        }
    }

    private static class SysLicInfo {
        String code = "";
        String name = "";
        int license;
        int used;
    }

    private static class OverlapStatus {
        final boolean ok;
        final String message;

        OverlapStatus(boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    private static String str(Object o) {
        return o == null ? "" : String.valueOf(o).trim();
    }

    private static String strOr(Object o, String fallback) {
        String s = str(o);
        return s.isEmpty() ? fallback : s;
    }

    private static int parseIntSafe(String raw, int fallback) {
        try {
            return Integer.parseInt(raw.trim());
        } catch (Exception ex) {
            return fallback;
        }
    }

    private static double round2(double v) {
        return Math.round(v * 100.0) / 100.0;
    }
}
