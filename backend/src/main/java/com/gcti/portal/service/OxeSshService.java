package com.gcti.portal.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.gcti.portal.dto.CommonDtos.AuditEventDto;
import com.gcti.portal.dto.DialPlanDtos.CustomerDto;
import com.gcti.portal.dto.DialPlanDtos.OxePresetDto;
import com.gcti.portal.dto.OxeDtos.OxeScriptRequest;
import com.gcti.portal.dto.OxeDtos.OxeScriptResponse;
import com.gcti.portal.dto.OxeExtendedDtos.OxeCheckItemDto;
import com.gcti.portal.dto.OxeExtendedDtos.OxeCheckRequest;
import com.gcti.portal.dto.OxeExtendedDtos.OxeCheckResponse;
import com.gcti.portal.dto.OxeExtendedDtos.OxeExecuteRequest;
import com.gcti.portal.dto.OxeExtendedDtos.OxeExecuteResponse;
import com.gcti.portal.dto.OxeExtendedDtos.OxeSshStatusResponse;
import com.gcti.portal.dto.OxeExtendedDtos.OxeSshTestRequest;
import com.gcti.portal.dto.OxeExtendedDtos.OxeSshTestResponse;
import com.gcti.portal.dto.OxeExtendedDtos.OxeUnifiedValidateResponse;
import com.gcti.portal.psdk.CustomerCatalogService;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFilePermission;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.EnumSet;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * Alcatel OXE Phase 2 direct SSH executor & live marker parser.
 * Ports ExtBatch's BuildPbxDuplicateCheckCommand / ParsePbxCheckMarkers / ResolveCenterName
 * and mgr -nodico -x / -X script execution cleanly to Linux backend SSH (/usr/bin/ssh).
 */
@Service
public class OxeSshService {

    private static final String OXE_DEFAULTS_KEY = "oxe.defaults";
    private static final String OXE_SECRET_KEY = "oxe.ssh.secret";
    private static final String OXE_CRYPTO_DOMAIN = "oxe-ssh:";
    private static final Pattern SAFE_HOST = Pattern.compile("^[a-zA-Z0-9._-]+$");
    private static final Pattern SAFE_USER = Pattern.compile("^[a-zA-Z0-9._-]+$");
    private static final Pattern MARKER_PATTERN = Pattern.compile("@@PX\\|([EC])\\|(\\d+)\\|([01])\\|([^|@]*)\\|([^|@]*)@@");
    private static final Pattern END_MARKER_PATTERN = Pattern.compile("@@PX_END\\|([A-Za-z0-9_]+)@@");

    private final JdbcTemplate jdbc;
    private final OxeScriptService oxeScriptService;
    private final OxeUnifiedService oxeUnifiedService;
    private final CustomerCatalogService customerCatalog;
    private final AuditService auditService;
    private final PortalSecretService secretService;
    private final ObjectMapper mapper = new ObjectMapper();

    public OxeSshService(
            JdbcTemplate jdbc,
            OxeScriptService oxeScriptService,
            OxeUnifiedService oxeUnifiedService,
            CustomerCatalogService customerCatalog,
            AuditService auditService,
            PortalSecretService secretService) {
        this.jdbc = jdbc;
        this.oxeScriptService = oxeScriptService;
        this.oxeUnifiedService = oxeUnifiedService;
        this.customerCatalog = customerCatalog;
        this.auditService = auditService;
        this.secretService = secretService;
    }

    // ==================== Settings & Credential Persistence ====================

    public void saveSecretsFromSettingsMap(Map<String, Object> oxeMap) {
        if (oxeMap == null) return;

        Map<String, String> existing = readSecretMap();
        boolean changed = false;

        Object clearPw = oxeMap.remove("clearSshPassword");
        if (Boolean.TRUE.equals(clearPw)) {
            existing.remove("passwordEnc");
            changed = true;
        }
        Object rawPw = oxeMap.remove("sshPassword");
        if (rawPw != null) {
            String pw = String.valueOf(rawPw);
            if (!pw.isEmpty()) {
                existing.put("passwordEnc", encryptSecret(pw));
                changed = true;
            }
        }

        Object clearKey = oxeMap.remove("clearSshPrivateKey");
        if (Boolean.TRUE.equals(clearKey)) {
            existing.remove("privateKeyEnc");
            changed = true;
        }
        Object rawKey = oxeMap.remove("sshPrivateKey");
        if (rawKey != null) {
            String key = String.valueOf(rawKey).trim();
            if (!key.isEmpty()) {
                existing.put("privateKeyEnc", encryptSecret(key + "\n"));
                changed = true;
            }
        }

        if (changed) {
            writeSecretMap(existing);
        }
    }

    public void enrichOxeSettingsView(Map<String, Object> oxeMap) {
        if (oxeMap == null) return;
        // Ensure zero raw secrets ever escape into GET /api/settings
        oxeMap.remove("sshPassword");
        oxeMap.remove("sshPrivateKey");
        oxeMap.remove("passwordEnc");
        oxeMap.remove("privateKeyEnc");

        Map<String, String> secrets = readSecretMap();
        boolean hasPw = notEmpty(secrets.get("passwordEnc"));
        boolean hasKey = notEmpty(secrets.get("privateKeyEnc"));

        oxeMap.putIfAbsent("defaultNode", 1);
        oxeMap.putIfAbsent("sshHostA", "10.62.130.34");
        oxeMap.putIfAbsent("sshHostB", "10.62.130.36");
        oxeMap.putIfAbsent("sshEnabled", false);
        oxeMap.putIfAbsent("activeNode", "A");
        oxeMap.putIfAbsent("sshPort", 22);
        oxeMap.putIfAbsent("sshUsername", "");
        oxeMap.putIfAbsent("sshAuthMode", "PASSWORD");
        oxeMap.put("hasSshPassword", hasPw);
        oxeMap.put("hasSshPrivateKey", hasKey);
        oxeMap.put("sshConfigured", isConfigured(oxeMap, hasPw, hasKey));
    }

    public OxeSshStatusResponse getStatus() {
        Map<String, Object> oxe = readDefaultsMap();
        Map<String, String> secrets = readSecretMap();
        boolean hasPw = notEmpty(secrets.get("passwordEnc"));
        boolean hasKey = notEmpty(secrets.get("privateKeyEnc"));

        OxeSshStatusResponse resp = new OxeSshStatusResponse();
        resp.sshEnabled = Boolean.TRUE.equals(oxe.get("sshEnabled"));
        resp.activeNode = "B".equalsIgnoreCase(str(oxe.get("activeNode"))) ? "B" : "A";
        resp.sshHostA = strOr(oxe.get("sshHostA"), "10.62.130.34");
        resp.sshHostB = strOr(oxe.get("sshHostB"), "10.62.130.36");
        resp.sshPort = intOr(oxe.get("sshPort"), 22);
        resp.sshUsername = str(oxe.get("sshUsername"));
        resp.sshAuthMode = "KEY".equalsIgnoreCase(str(oxe.get("sshAuthMode"))) ? "KEY" : "PASSWORD";
        resp.hasSshPassword = hasPw;
        resp.hasSshPrivateKey = hasKey;
        resp.defaultNode = Math.max(1, intOr(oxe.get("defaultNode"), 1));
        resp.profExt = strOr(oxe.get("profExt"), "31090");
        resp.profLogin = strOr(oxe.get("profLogin"), "71090");
        resp.sshConfigured = isConfigured(oxe, hasPw, hasKey);
        return resp;
    }

    private boolean isConfigured(Map<String, Object> oxe, boolean hasPw, boolean hasKey) {
        String user = str(oxe.get("sshUsername"));
        if (user.isEmpty()) return false;
        String mode = "KEY".equalsIgnoreCase(str(oxe.get("sshAuthMode"))) ? "KEY" : "PASSWORD";
        String active = "B".equalsIgnoreCase(str(oxe.get("activeNode"))) ? "B" : "A";
        String host = "B".equals(active)
                ? strOr(oxe.get("sshHostB"), "10.62.130.36")
                : strOr(oxe.get("sshHostA"), "10.62.130.34");
        if (host.isEmpty()) return false;
        return "KEY".equals(mode) ? hasKey : hasPw;
    }

    // ==================== SSH Test ====================

    public OxeSshTestResponse testConnection(OxeSshTestRequest req) {
        long startNs = System.nanoTime();
        OxeSshStatusResponse status = getStatus();
        Map<String, String> secrets = readSecretMap();

        String node = (req != null && "B".equalsIgnoreCase(str(req.targetNode))) ? "B"
                : ((req != null && "A".equalsIgnoreCase(str(req.targetNode))) ? "A" : status.activeNode);
        String defaultHost = "B".equals(node) ? status.sshHostB : status.sshHostA;
        String host = (req != null && notEmpty(req.host)) ? req.host.trim() : defaultHost;
        int port = (req != null && req.sshPort != null && req.sshPort > 0) ? req.sshPort : status.sshPort;
        String username = (req != null && notEmpty(req.sshUsername)) ? req.sshUsername.trim() : status.sshUsername;
        String authMode = (req != null && notEmpty(req.sshAuthMode))
                ? ("KEY".equalsIgnoreCase(req.sshAuthMode.trim()) ? "KEY" : "PASSWORD")
                : status.sshAuthMode;

        String password = (req != null && notEmpty(req.sshPassword))
                ? req.sshPassword
                : decryptSecret(secrets.get("passwordEnc"));
        String privateKey = (req != null && notEmpty(req.sshPrivateKey))
                ? req.sshPrivateKey
                : decryptSecret(secrets.get("privateKeyEnc"));

        OxeSshTestResponse resp = new OxeSshTestResponse();
        resp.host = host;
        resp.port = port;
        resp.username = username;

        try {
            String probeCmd = "echo \"__OXE_SSH_OK__\" && hostname && whoami && (command -v mgr || echo \"mgr_not_found\") && (role 2>/dev/null | head -n 1 || true)\n";
            SshExecResult res = runSshScript(host, port, username, authMode, password, privateKey, probeCmd, 15);
            resp.elapsedSeconds = round2((System.nanoTime() - startNs) / 1_000_000_000.0);
            resp.output = res.stdout.trim();
            if (res.exitCode == 0 && res.stdout.contains("__OXE_SSH_OK__")) {
                resp.ok = true;
            } else {
                resp.ok = false;
                resp.error = notEmpty(res.stderr) ? res.stderr.trim()
                        : (notEmpty(res.stdout) ? res.stdout.trim() : ("SSH 종료 코드 " + res.exitCode));
            }
        } catch (Exception ex) {
            resp.elapsedSeconds = round2((System.nanoTime() - startNs) / 1_000_000_000.0);
            resp.ok = false;
            resp.error = ex.getMessage();
        }
        return resp;
    }

    // ==================== Live PBX Lookup (ExtBatch Exact Markers) ====================

    public OxeCheckResponse checkPbx(OxeCheckRequest req) {
        long startNs = System.nanoTime();
        OxeSshStatusResponse status = getStatus();

        OxeCheckResponse resp = new OxeCheckResponse();
        resp.sshEnabled = status.sshEnabled;
        resp.sshConfigured = status.sshConfigured;

        ResolvedNumbers nums = resolveNumbers(
                req != null ? req.unifiedRaw : null,
                req != null ? req.dnRaw : null,
                req != null ? req.ctiRaw : null);
        resp.dnList = nums.dnList;
        resp.ctiList = nums.ctiList;

        if (!nums.errors.isEmpty()) {
            resp.ok = false;
            resp.error = nums.errors.get(0);
            return resp;
        }
        if (nums.dnList.isEmpty() && nums.ctiList.isEmpty()) {
            resp.ok = false;
            resp.error = "조회할 내선(3XXXX) 또는 CTI ID(7XXXX)를 입력하세요.";
            return resp;
        }

        if (!status.sshEnabled || !status.sshConfigured) {
            resp.ok = false;
            resp.error = "OXE SSH 자동 연동이 활성화되지 않았습니다. [시스템 · 관리자 > 연결 관리]에서 OXE SSH 계정과 활성 옵션을 저장하세요.";
            return resp;
        }

        String nodeKey = (req != null && "B".equalsIgnoreCase(str(req.targetNode))) ? "B"
                : ((req != null && "A".equalsIgnoreCase(str(req.targetNode))) ? "A" : status.activeNode);
        String host = "B".equals(nodeKey) ? status.sshHostB : status.sshHostA;
        resp.host = host;
        resp.nodeLabel = "Node " + nodeKey + " (" + host + ")";

        int nodeNum = (req != null && req.nodeNumber != null && req.nodeNumber > 0)
                ? req.nodeNumber : status.defaultNode;
        String token = "P" + UUID.randomUUID().toString().replace("-", "").substring(0, 10);
        String cmd = buildPbxDuplicateCheckCommand(nums.dnList, nums.ctiList, nodeNum, token);

        SshCredentials creds = loadCredentials(status);
        try {
            int timeoutSec = Math.min(90, Math.max(25, (nums.dnList.size() + nums.ctiList.size()) * 2));
            SshExecResult exec = runSshScript(
                    host, status.sshPort, creds.username, creds.authMode, creds.password, creds.privateKey, cmd, timeoutSec);
            resp.elapsedSeconds = round2((System.nanoTime() - startNs) / 1_000_000_000.0);
            resp.rawOutput = exec.stdout;

            if (exec.exitCode != 0 && !exec.stdout.contains("@@PX_END|" + token + "@@")) {
                resp.ok = false;
                resp.error = notEmpty(exec.stderr) ? exec.stderr.trim() : ("OXE 조회 실패 (exit=" + exec.exitCode + ")");
                auditService.recordSimple("ERROR", "OXE", "Check", String.join(",", nums.all()), "", host, resp.error);
                return resp;
            }

            Map<String, OxeCheckItemDto> parsed = new HashMap<>();
            List<CustomerDto> customers = customerCatalog.loadAllDtos();
            boolean sawEnd = parsePbxCheckMarkers(exec.stdout, token, parsed, customers);

            List<OxeCheckItemDto> ordered = new ArrayList<>();
            int missing = 0;
            int dupCount = 0;

            for (String dn : nums.dnList) {
                OxeCheckItemDto item = parsed.get("E|" + dn);
                if (item != null) {
                    ordered.add(item);
                    if (item.exists) dupCount++;
                } else {
                    missing++;
                }
            }
            for (String cti : nums.ctiList) {
                OxeCheckItemDto item = parsed.get("C|" + cti);
                if (item != null) {
                    ordered.add(item);
                    if (item.exists) dupCount++;
                } else {
                    missing++;
                }
            }

            if (!sawEnd || missing > 0) {
                resp.ok = false;
                resp.items = ordered;
                resp.error = "일부 번호의 OXE 조회 응답이 누락되었습니다 (" + missing + "건). "
                        + (notEmpty(exec.stderr) ? exec.stderr.trim() : "");
                auditService.recordSimple("ERROR", "OXE", "Check", String.join(",", nums.all()), "", host, resp.error);
                return resp;
            }

            resp.ok = true;
            resp.items = ordered;
            auditService.recordSimple("CHECK", "OXE", "Subscriber/ACD2",
                    "Ext " + nums.dnList.size() + ", CTI " + nums.ctiList.size(),
                    "", host, "OXE 실시간 조회 완료 (사용중 " + dupCount + "건)");
            return resp;
        } catch (Exception ex) {
            resp.elapsedSeconds = round2((System.nanoTime() - startNs) / 1_000_000_000.0);
            resp.ok = false;
            resp.error = ex.getMessage();
            auditService.recordSimple("ERROR", "OXE", "Check", String.join(",", nums.all()), "", host, ex.getMessage());
            return resp;
        }
    }

    // ==================== Execute OXE Create / Delete via SSH ====================

    public OxeExecuteResponse executeOxe(OxeExecuteRequest req) {
        long startNs = System.nanoTime();
        OxeSshStatusResponse status = getStatus();

        OxeExecuteResponse resp = new OxeExecuteResponse();
        resp.sshConfigured = status.sshConfigured;

        ResolvedNumbers nums = resolveNumbers(
                req != null ? req.unifiedRaw : null,
                req != null ? req.dnRaw : null,
                req != null ? req.ctiRaw : null);

        if (!nums.errors.isEmpty()) {
            resp.ok = false;
            resp.errors.addAll(nums.errors);
            resp.message = nums.errors.get(0);
            return resp;
        }

        String mode = (req != null && "delete".equalsIgnoreCase(str(req.mode))) ? "delete" : "create";
        int nodeNum = (req != null && req.nodeNumber != null && req.nodeNumber > 0) ? req.nodeNumber : status.defaultNode;

        OxeScriptRequest buildReq = new OxeScriptRequest();
        buildReq.mode = mode;
        buildReq.customerName = req != null ? str(req.customerName) : "";
        buildReq.dnRaw = String.join(" ", nums.dnList);
        buildReq.ctiRaw = String.join(" ", nums.ctiList);
        buildReq.entityNo = req != null ? str(req.entityNo) : "";
        buildReq.agentPg = req != null ? str(req.agentPg) : "";
        buildReq.profileExt = req != null ? str(req.profileExt) : "";
        buildReq.profileLogin = req != null ? str(req.profileLogin) : "";
        applyEffectiveProfiles(buildReq);
        buildReq.nodeNumber = nodeNum;
        buildReq.deliveryMode = (status.sshEnabled && status.sshConfigured) ? "SSH_AUTO" : "COPY";

        // Validate + build exact OXE script without recording duplicate audit yet
        OxeScriptResponse built = oxeScriptService.buildAndValidate(buildReq, false);
        resp.dnList = built.dnList;
        resp.ctiList = built.ctiList;
        resp.lineCount = built.lineCount;
        resp.script = built.script;

        if (!built.ok) {
            resp.ok = false;
            resp.errors = built.errors;
            resp.message = built.errors.isEmpty() ? "스크립트 생성 실패" : built.errors.get(0);
            auditService.recordSimple("ERROR", "OXE", mode,
                    String.join(",", nums.all()), buildReq.customerName, "", resp.message);
            return resp;
        }

        if (!status.sshEnabled || !status.sshConfigured) {
            resp.ok = false;
            resp.sshExecuted = false;
            resp.executionMode = "MANUAL_COPY";
            resp.message = "OXE SSH 자동 연동이 비활성화되어 있습니다. [연결 관리]에서 OXE SSH를 활성화하거나 아래 스크립트를 수동 실행하세요.";
            return resp;
        }

        String nodeKey = (req != null && "B".equalsIgnoreCase(str(req.targetNode))) ? "B"
                : ((req != null && "A".equalsIgnoreCase(str(req.targetNode))) ? "A" : status.activeNode);
        String host = "B".equals(nodeKey) ? status.sshHostB : status.sshHostA;
        resp.host = host;
        resp.nodeLabel = "Node " + nodeKey + " (" + host + ")";

        SshCredentials creds = loadCredentials(status);
        try {
            int timeoutSec = Math.min(120, Math.max(30, (built.dnList.size() + built.ctiList.size()) * 2));
            SshExecResult exec = runSshScript(
                    host, status.sshPort, creds.username, creds.authMode, creds.password, creds.privateKey, built.script, timeoutSec);
            resp.elapsedSeconds = round2((System.nanoTime() - startNs) / 1_000_000_000.0);
            resp.stdoutText = exec.stdout;
            resp.stderrText = exec.stderr;
            resp.sshExecuted = true;
            resp.executionMode = "SSH_AUTO";

            boolean aborted = exec.stdout.contains("[ABORT]") || exec.exitCode != 0;
            if (aborted) {
                resp.ok = false;
                resp.message = exec.stdout.contains("[ABORT]")
                        ? "OXE mgr -nodico -x 구문 검증에서 중단되었습니다 ([ABORT])."
                        : ("OXE SSH 실행 오류 (exit=" + exec.exitCode + ")");
                auditService.recordSimple("ERROR", "OXE", mode,
                        "Ext " + built.dnList.size() + ", CTI " + built.ctiList.size(),
                        buildReq.customerName, host, resp.message);
                return resp;
            }

            resp.ok = true;
            resp.message = ("create".equals(mode) ? "OXE 생성" : "OXE 삭제")
                    + " SSH 실행 완료 (" + resp.nodeLabel + " · 내선 " + built.dnList.size() + " / CTI " + built.ctiList.size() + ")";

            recordPbxObjectAudits(mode, built, buildReq, host);
            return resp;
        } catch (Exception ex) {
            resp.elapsedSeconds = round2((System.nanoTime() - startNs) / 1_000_000_000.0);
            resp.ok = false;
            resp.sshExecuted = false;
            resp.executionMode = "SSH_AUTO";
            resp.message = "OXE SSH 실행 예외: " + ex.getMessage();
            auditService.recordSimple("ERROR", "OXE", mode,
                    String.join(",", nums.all()), buildReq.customerName, host, ex.getMessage());
            return resp;
        }
    }

    private void recordPbxObjectAudits(String mode, OxeScriptResponse built, OxeScriptRequest req, String host) {
        String action = "delete".equals(mode) ? "DELETE" : "CREATE";
        String op = auditService.currentUsername();
        List<AuditEventDto> events = new ArrayList<>();
        String detail = "create".equals(mode)
                ? ("SSH(" + host + ") Node=" + req.nodeNumber + ", Entity=" + req.entityNo + ", PG=" + req.agentPg)
                : ("SSH(" + host + ") Node=" + req.nodeNumber + " 삭제");

        for (String dn : built.dnList) {
            AuditEventDto ev = new AuditEventDto();
            ev.action = action;
            ev.target = "OXE";
            ev.objectType = "Subscriber (Ext)";
            ev.name = dn;
            ev.customer = req.customerName;
            ev.path = "OXE:" + host;
            ev.detail = detail;
            events.add(ev);
        }
        for (String cti : built.ctiList) {
            AuditEventDto ev = new AuditEventDto();
            ev.action = action;
            ev.target = "OXE";
            ev.objectType = "Subscriber / ACD2";
            ev.name = cti;
            ev.customer = req.customerName;
            ev.path = "OXE:" + host;
            ev.detail = detail;
            events.add(ev);
        }
        auditService.recordEvents(events);
        if (events.isEmpty()) {
            auditService.recordWithOperator(op, action, "OXE", "Script", "", req.customerName, host, detail, null);
        }
    }

    // ==================== ExtBatch Parity: Command & Marker Parser ====================

    public static String buildPbxDuplicateCheckCommand(List<String> dnList, List<String> ctiList, int nodeNumber, String token) {
        if (nodeNumber <= 0) nodeNumber = 1;
        String dns = (dnList != null && !dnList.isEmpty()) ? String.join(" ", dnList) : "";
        String ctis = (ctiList != null && !ctiList.isEmpty()) ? String.join(" ", ctiList) : "";

        StringBuilder sb = new StringBuilder();
        sb.append("if ! command -v mgr >/dev/null 2>&1; then echo \"[ERR] mgr 명령을 찾을 수 없습니다 (PATH 확인 필요)\" >&2; exit 127; fi\n");
        sb.append("printf '@@PX_START|").append(token).append("@@\\n'\n");
        sb.append("_nd=").append(nodeNumber)
          .append("; _dns=\"").append(dns)
          .append("\"; _ctis=\"").append(ctis).append("\"\n");
        sb.append("_sub=$({ printf 'Subscriber\\n4\\n%s\\n1\\n2\\n' \"$_nd\"; ")
          .append("for x in $_dns $_ctis; do printf '%s\\n' \"$x\"; done; ")
          .append("printf '$\\n$\\n$\\n$\\n'; } ")
          .append("| mgr -nodico -line 2>/dev/null ")
          .append("| awk '/GOT_NO_ANSWER|Displaying Object/{c=\"\"}")
          .append("/^[[:space:]]*Directory_Number[[:space:]]*:/{c=$NF;gsub(/[^0-9]/,\"\",c);if(c!=\"\")ex[c]=1}")
          .append("/^[[:space:]]*Entity_Number[[:space:]]*:/{if(c!=\"\"){v=$NF;gsub(/[^0-9]/,\"\",v);ent[c]=v}}")
          .append("END{for(k in ex)printf \"%s=%s \",k,ent[k]}')\n");

        sb.append("for x in $_dns; do _e=\"\"; _f=0; ")
          .append("for p in $_sub; do case \"$p\" in \"$x=\"*) _e=\"${p#*=}\"; _f=1; break ;; esac; done; ")
          .append("printf '@@P%s|E|%s|%s|%s|@@\\n' \"X\" \"$x\" \"$_f\" \"$_e\"; done\n");

        sb.append("for x in $_ctis; do _e=\"\"; _f=0; _pg=\"\"; ")
          .append("for p in $_sub; do case \"$p\" in \"$x=\"*) _e=\"${p#*=}\"; _f=1; break ;; esac; done; ")
          .append("if [ \"$_f\" = \"1\" ]; then ")
          .append("_pg=$(printf 'ACD2_Attaching_List\\n4\\n%s\\n1\\n1\\n1\\n%s\\n1\\n1\\n$\\n$\\n' \"$_nd\" \"$x\" ")
          .append("| mgr -nodico -line 2>/dev/null ")
          .append("| awk -F':' 'BEGIN{m=0}/Processing_Group_MCDU/{gsub(/[^0-9]/,\"\",$2);if($2!=\"\"){printf \"%s%s\",(m?\",\":\"\"),$2;m++}}'); ")
          .append("fi; ")
          .append("printf '@@P%s|C|%s|%s|%s|%s@@\\n' \"X\" \"$x\" \"$_f\" \"$_e\" \"$_pg\"; done\n");

        sb.append("printf '@@PX_E%s|").append(token).append("@@\\n' \"ND\"\n");
        return sb.toString();
    }

    public static boolean parsePbxCheckMarkers(
            String stdout,
            String currentToken,
            Map<String, OxeCheckItemDto> parsed,
            List<CustomerDto> customers) {
        if (stdout == null || stdout.isEmpty()) return false;
        String compact = stdout.replace("\r", "").replace("\n", "");
        String slice = compact;
        String startMarker = "@@PX_START|" + currentToken + "@@";
        int startIdx = compact.indexOf(startMarker);
        if (startIdx >= 0) {
            slice = compact.substring(startIdx + startMarker.length());
        }

        Matcher m = MARKER_PATTERN.matcher(slice);
        while (m.find()) {
            OxeCheckItemDto item = new OxeCheckItemDto();
            item.kind = m.group(1);
            item.number = m.group(2);
            item.exists = "1".equals(m.group(3));
            item.entityNo = m.group(4) != null ? m.group(4).trim() : "";
            String pgRaw = m.group(5) != null ? m.group(5).trim() : "";

            List<String> pgs = new ArrayList<>();
            if (!pgRaw.isEmpty()) {
                for (String p : pgRaw.split(",")) {
                    String t = p.trim();
                    if (!t.isEmpty() && !pgs.contains(t)) pgs.add(t);
                }
            }
            item.pgs = pgs;
            item.customerName = item.exists ? resolveCenterName(customers, item.entityNo, pgs) : "";
            parsed.put(item.kind + "|" + item.number, item);
        }

        Matcher em = END_MARKER_PATTERN.matcher(slice);
        while (em.find()) {
            if (currentToken.equals(em.group(1))) {
                return true;
            }
        }
        return false;
    }

    public static String resolveCenterName(List<CustomerDto> customers, String entityNo, List<String> pgs) {
        if (customers == null || customers.isEmpty()) return "unknown";
        String ent = entityNo != null ? entityNo.trim() : "";
        Set<String> pgSet = new LinkedHashSet<>();
        if (pgs != null) {
            for (String p : pgs) {
                if (p != null && !p.trim().isEmpty()) pgSet.add(p.trim());
            }
        }

        List<String> tierBoth = new ArrayList<>();
        List<String> tierPg = new ArrayList<>();
        List<String> tierEnt = new ArrayList<>();

        for (CustomerDto c : customers) {
            if (c == null || c.oxePresets == null || c.name == null || c.name.trim().isEmpty()) continue;
            for (OxePresetDto p : c.oxePresets) {
                if (p == null) continue;
                String pEnt = p.entityNo != null ? p.entityNo.trim() : "";
                String pPg = p.agentPg != null ? p.agentPg.trim() : "";

                boolean pgMatch = !pPg.isEmpty() && pgSet.contains(pPg);
                boolean entMatch = !ent.isEmpty() && !"0".equals(ent) && ent.equals(pEnt);
                if ("1".equals(ent) && !pgSet.contains("60991")) entMatch = false;

                if (pgMatch && entMatch) {
                    if (!tierBoth.contains(c.name)) tierBoth.add(c.name);
                } else if (pgMatch) {
                    if (!tierPg.contains(c.name)) tierPg.add(c.name);
                } else if (entMatch) {
                    if (!tierEnt.contains(c.name)) tierEnt.add(c.name);
                }
            }
        }

        List<String> chosen = !tierBoth.isEmpty() ? tierBoth : (!tierPg.isEmpty() ? tierPg : tierEnt);
        return !chosen.isEmpty() ? String.join(", ", chosen) : "unknown";
    }

    /**
     * Resolve missing Profile 내선/CTI using center OXE preset first, then global 연결 관리 defaults.
     */
    public void applyEffectiveProfiles(OxeScriptRequest req) {
        if (req == null) return;
        OxeSshStatusResponse status = getStatus();
        String pExt = str(req.profileExt);
        String pLog = str(req.profileLogin);
        if (pExt.isEmpty() || pLog.isEmpty()) {
            String[] resolved = resolvePresetProfiles(req.customerName, req.entityNo, req.agentPg);
            if (pExt.isEmpty()) pExt = notEmpty(resolved[0]) ? resolved[0] : status.profExt;
            if (pLog.isEmpty()) pLog = notEmpty(resolved[1]) ? resolved[1] : status.profLogin;
        }
        req.profileExt = pExt;
        req.profileLogin = pLog;
    }

    private String[] resolvePresetProfiles(String customerName, String entityNo, String agentPg) {
        String ext = "";
        String login = "";
        if (!notEmpty(customerName)) return new String[]{ext, login};
        CustomerDto cust = customerCatalog.findDtoByName(customerName.trim());
        if (cust == null || cust.oxePresets == null || cust.oxePresets.isEmpty()) return new String[]{ext, login};

        String ent = str(entityNo);
        String pg = str(agentPg);
        OxePresetDto best = null;
        for (OxePresetDto p : cust.oxePresets) {
            if (p == null) continue;
            if (notEmpty(ent) && notEmpty(pg) && ent.equals(str(p.entityNo)) && pg.equals(str(p.agentPg))) {
                best = p;
                break;
            }
        }
        if (best == null) {
            for (OxePresetDto p : cust.oxePresets) {
                if (p == null) continue;
                if ((notEmpty(ent) && ent.equals(str(p.entityNo))) || (notEmpty(pg) && pg.equals(str(p.agentPg)))) {
                    best = p;
                    break;
                }
            }
        }
        if (best != null) {
            ext = str(best.sampleExt);
            login = str(best.sampleLoginId);
        }
        for (OxePresetDto p : cust.oxePresets) {
            if (p == null) continue;
            if (ext.isEmpty() && notEmpty(p.sampleExt)) ext = str(p.sampleExt);
            if (login.isEmpty() && notEmpty(p.sampleLoginId)) login = str(p.sampleLoginId);
        }
        return new String[]{ext, login};
    }

    // ==================== SSH Process Runner ====================

    private SshExecResult runSshScript(
            String host,
            int port,
            String username,
            String authMode,
            String password,
            String privateKey,
            String scriptContent,
            int timeoutSeconds) throws Exception {

        if (host == null || !SAFE_HOST.matcher(host).matches()) {
            throw new IllegalArgumentException("올바르지 않은 OXE SSH 호스트입니다: " + host);
        }
        if (username == null || !SAFE_USER.matcher(username).matches()) {
            throw new IllegalArgumentException("올바르지 않은 OXE SSH 계정입니다.");
        }
        if (port <= 0 || port > 65535) {
            throw new IllegalArgumentException("올바르지 않은 SSH 포트입니다: " + port);
        }
        boolean useKey = "KEY".equalsIgnoreCase(authMode);
        if (useKey && !notEmpty(privateKey)) {
            throw new IllegalStateException("OXE SSH 개인 키가 등록되어 있지 않습니다.");
        }
        if (!useKey && !notEmpty(password)) {
            throw new IllegalStateException("OXE SSH 비밀번호가 등록되어 있지 않습니다.");
        }

        SshExecResult res = invokeSshOnce(host, port, username, useKey, password, privateKey, scriptContent, timeoutSeconds, false);
        String combinedErr = (res.stderr + "\n" + res.stdout).toLowerCase(Locale.ROOT);
        if (res.exitCode != 0 && (combinedErr.contains("no matching key exchange method")
                || combinedErr.contains("unable to negotiate"))) {
            res = invokeSshOnce(host, port, username, useKey, password, privateKey, scriptContent, timeoutSeconds, true);
        }
        return res;
    }

    private SshExecResult invokeSshOnce(
            String host,
            int port,
            String username,
            boolean useKey,
            String password,
            String privateKey,
            String scriptContent,
            int timeoutSeconds,
            boolean legacyKexFallback) throws Exception {

        Path tempDir = Files.createTempDirectory("oxe-ssh-");
        try {
            // Per-process OpenSSL config enabling SHA-1 signatures for legacy OXE OpenSSH_5.3 without altering OS policy
            Path opensslConf = tempDir.resolve("openssl_sha1.cnf");
            String opensslBody =
                    "openssl_conf = openssl_init\n"
                    + "[openssl_init]\n"
                    + "alg_section = evp_properties\n"
                    + "[evp_properties]\n"
                    + "rh-allow-sha1-signatures = yes\n";
            Files.write(opensslConf, opensslBody.getBytes(StandardCharsets.UTF_8));

            List<String> cmd = new ArrayList<>();
            cmd.add(new File("/usr/bin/ssh").canExecute() ? "/usr/bin/ssh" : "ssh");
            cmd.add("-F");
            cmd.add("/dev/null");
            cmd.add("-T");
            cmd.add("-o");
            cmd.add("StrictHostKeyChecking=no");
            cmd.add("-o");
            cmd.add("UserKnownHostsFile=/dev/null");
            cmd.add("-o");
            cmd.add("ConnectTimeout=8");
            cmd.add("-o");
            cmd.add("ServerAliveInterval=15");
            cmd.add("-o");
            cmd.add("LogLevel=ERROR");
            cmd.add("-o");
            cmd.add("HostKeyAlgorithms=+ssh-rsa");

            if (legacyKexFallback) {
                cmd.add("-o");
                cmd.add("KexAlgorithms=+diffie-hellman-group-exchange-sha1,diffie-hellman-group14-sha1");
            }

            Path askpassPath = null;
            if (useKey) {
                Path keyPath = tempDir.resolve("id_oxe");
                String normKey = privateKey.replace("\r\n", "\n");
                if (!normKey.endsWith("\n")) normKey += "\n";
                Files.write(keyPath, normKey.getBytes(StandardCharsets.UTF_8));
                chmodSafe(keyPath, EnumSet.of(PosixFilePermission.OWNER_READ, PosixFilePermission.OWNER_WRITE));
                cmd.add("-i");
                cmd.add(keyPath.toAbsolutePath().toString());
                cmd.add("-o");
                cmd.add("BatchMode=yes");
                cmd.add("-o");
                cmd.add("IdentitiesOnly=yes");
            } else {
                askpassPath = tempDir.resolve("askpass.sh");
                String askScript = "#!/bin/sh\nprintf '%s\\n' \"$OXE_SSH_SECRET\"\n";
                Files.write(askpassPath, askScript.getBytes(StandardCharsets.UTF_8));
                chmodSafe(askpassPath, EnumSet.of(
                        PosixFilePermission.OWNER_READ,
                        PosixFilePermission.OWNER_WRITE,
                        PosixFilePermission.OWNER_EXECUTE));
                cmd.add("-o");
                cmd.add("BatchMode=no");
                cmd.add("-o");
                cmd.add("PubkeyAuthentication=no");
                cmd.add("-o");
                cmd.add("PreferredAuthentications=password,keyboard-interactive");
                cmd.add("-o");
                cmd.add("NumberOfPasswordPrompts=1");
            }

            cmd.add("-p");
            cmd.add(Integer.toString(port));
            cmd.add(username + "@" + host);
            cmd.add("/bin/sh -s");

            ProcessBuilder pb = new ProcessBuilder(cmd);
            Map<String, String> env = pb.environment();
            env.put("OPENSSL_CONF", opensslConf.toAbsolutePath().toString());
            env.put("OPENSSL_ENABLE_SHA1_SIGNATURES", "1");
            if (!useKey && askpassPath != null) {
                env.put("SSH_ASKPASS", askpassPath.toAbsolutePath().toString());
                env.put("SSH_ASKPASS_REQUIRE", "force");
                env.put("DISPLAY", ":0");
                env.put("OXE_SSH_SECRET", password);
            }

            Process proc = pb.start();

            ByteArrayOutputStream outBuf = new ByteArrayOutputStream();
            ByteArrayOutputStream errBuf = new ByteArrayOutputStream();
            Thread tOut = drainStream(proc.getInputStream(), outBuf);
            Thread tErr = drainStream(proc.getErrorStream(), errBuf);

            try (OutputStream os = proc.getOutputStream()) {
                String envPrelude =
                        "[ -f /etc/profile ] && . /etc/profile >/dev/null 2>&1 || true\n"
                        + "[ -f \"$HOME/.profile\" ] && . \"$HOME/.profile\" >/dev/null 2>&1 || true\n"
                        + "[ -f \"$HOME/.bash_profile\" ] && . \"$HOME/.bash_profile\" >/dev/null 2>&1 || true\n"
                        + "PATH=\"$PATH:/DHS3bin/oneshot/mtcl:/DHS3bin/servers:/DHS3bin/x25:/DHS3bin/mtcl:/usr2/oneshot/mtcl:/usr2/oneshot/bin:/usr/sbin:/sbin\"\n"
                        + "export PATH\n";
                String lfScript = envPrelude + (scriptContent != null ? scriptContent : "").replace("\r\n", "\n");
                if (!lfScript.endsWith("\n")) lfScript += "\n";
                os.write(lfScript.getBytes(StandardCharsets.UTF_8));
                os.flush();
            } catch (Exception ignored) {
            }

            boolean finished = proc.waitFor(timeoutSeconds, TimeUnit.SECONDS);
            if (!finished) {
                proc.destroyForcibly();
                tOut.join(1000);
                tErr.join(1000);
                throw new IllegalStateException("OXE SSH 응답 시간 초과 (" + timeoutSeconds + "초)");
            }

            tOut.join(2000);
            tErr.join(2000);

            SshExecResult res = new SshExecResult();
            res.exitCode = proc.exitValue();
            res.stdout = new String(outBuf.toByteArray(), StandardCharsets.UTF_8);
            res.stderr = new String(errBuf.toByteArray(), StandardCharsets.UTF_8);
            return res;
        } finally {
            deleteRecursively(tempDir);
        }
    }

    private static Thread drainStream(InputStream is, ByteArrayOutputStream out) {
        Thread t = new Thread(() -> {
            byte[] buf = new byte[4096];
            int len;
            try {
                while ((len = is.read(buf)) != -1) {
                    if (out.size() < 512 * 1024) {
                        out.write(buf, 0, len);
                    }
                }
            } catch (Exception ignored) {
            }
        });
        t.setDaemon(true);
        t.start();
        return t;
    }

    private static void chmodSafe(Path p, Set<PosixFilePermission> perms) {
        try {
            Files.setPosixFilePermissions(p, perms);
        } catch (UnsupportedOperationException ignored) {
        } catch (Exception ignored) {
        }
    }

    private static void deleteRecursively(Path dir) {
        if (dir == null) return;
        try {
            Files.walk(dir)
                    .sorted(Comparator.reverseOrder())
                    .map(Path::toFile)
                    .forEach(File::delete);
        } catch (Exception ignored) {
        }
    }

    // ==================== Internal Helpers ====================

    private ResolvedNumbers resolveNumbers(String unifiedRaw, String dnRaw, String ctiRaw) {
        ResolvedNumbers out = new ResolvedNumbers();
        if (notEmpty(unifiedRaw)) {
            OxeUnifiedValidateResponse uni = oxeUnifiedService.validateUnified(unifiedRaw);
            out.dnList = uni.dnList;
            out.ctiList = uni.ctiList;
            out.errors = uni.errors;
            return out;
        }
        String joined = (str(dnRaw) + " " + str(ctiRaw)).trim();
        if (!joined.isEmpty()) {
            OxeUnifiedValidateResponse uni = oxeUnifiedService.validateUnified(joined);
            out.dnList = uni.dnList;
            out.ctiList = uni.ctiList;
            out.errors = uni.errors;
        }
        return out;
    }

    private SshCredentials loadCredentials(OxeSshStatusResponse status) {
        Map<String, String> secrets = readSecretMap();
        SshCredentials c = new SshCredentials();
        c.username = status.sshUsername;
        c.authMode = status.sshAuthMode;
        c.password = decryptSecret(secrets.get("passwordEnc"));
        c.privateKey = decryptSecret(secrets.get("privateKeyEnc"));
        return c;
    }

    private Map<String, Object> readDefaultsMap() {
        List<String> rows = jdbc.query(
                "SELECT setting_value::text FROM portal_settings WHERE setting_key = ?",
                (rs, rn) -> rs.getString(1), OXE_DEFAULTS_KEY);
        if (rows.isEmpty()) return new LinkedHashMap<>();
        try {
            Map<String, Object> m = mapper.readValue(rows.get(0), new TypeReference<LinkedHashMap<String, Object>>() {});
            return m != null ? m : new LinkedHashMap<>();
        } catch (Exception ex) {
            return new LinkedHashMap<>();
        }
    }

    private Map<String, String> readSecretMap() {
        List<String> rows = jdbc.query(
                "SELECT setting_value::text FROM portal_settings WHERE setting_key = ?",
                (rs, rn) -> rs.getString(1), OXE_SECRET_KEY);
        if (rows.isEmpty()) return new LinkedHashMap<>();
        try {
            Map<String, String> m = mapper.readValue(rows.get(0), new TypeReference<LinkedHashMap<String, String>>() {});
            return m != null ? m : new LinkedHashMap<>();
        } catch (Exception ex) {
            return new LinkedHashMap<>();
        }
    }

    private void writeSecretMap(Map<String, String> value) {
        try {
            String json = mapper.writeValueAsString(value);
            String op = auditService.currentUsername();
            jdbc.update(
                    "INSERT INTO portal_settings (setting_key, setting_value, updated_by, updated_at) "
                    + "VALUES (?, ?::jsonb, ?, NOW()) "
                    + "ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value, updated_by = EXCLUDED.updated_by, updated_at = NOW()",
                    OXE_SECRET_KEY, json, op);
        } catch (Exception ex) {
            throw new IllegalStateException("OXE SSH 보안 설정 저장 실패: " + ex.getMessage(), ex);
        }
    }

    private String encryptSecret(String plain) {
        return secretService.encryptSecret(OXE_CRYPTO_DOMAIN, plain);
    }

    private String decryptSecret(String stored) {
        return secretService.decryptSecret(OXE_CRYPTO_DOMAIN, stored);
    }

    private static String str(Object o) {
        return o == null ? "" : String.valueOf(o).trim();
    }

    private static String strOr(Object o, String fallback) {
        String s = str(o);
        return s.isEmpty() ? fallback : s;
    }

    private static int intOr(Object o, int fallback) {
        try {
            return o == null ? fallback : Integer.parseInt(String.valueOf(o).trim());
        } catch (Exception ex) {
            return fallback;
        }
    }

    private static boolean notEmpty(String s) {
        return s != null && !s.trim().isEmpty();
    }

    private static double round2(double v) {
        return Math.round(v * 100.0) / 100.0;
    }

    private static class ResolvedNumbers {
        List<String> dnList = new ArrayList<>();
        List<String> ctiList = new ArrayList<>();
        List<String> errors = new ArrayList<>();

        List<String> all() {
            List<String> a = new ArrayList<>(dnList);
            a.addAll(ctiList);
            return a;
        }
    }

    private static class SshCredentials {
        String username;
        String authMode;
        String password;
        String privateKey;
    }

    private static class SshExecResult {
        int exitCode;
        String stdout = "";
        String stderr = "";
    }
}
