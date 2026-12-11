package com.gcti.portal.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.gcti.portal.dto.AuthDtos.IpAllowlistAddRequest;
import com.gcti.portal.dto.AuthDtos.IpAllowlistEntryDto;
import com.gcti.portal.dto.AuthDtos.IpAllowlistMemoRequest;
import com.gcti.portal.dto.AuthDtos.IpAllowlistRemoveRequest;
import com.gcti.portal.dto.AuthDtos.IpAllowlistResponse;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;

@Service
public class IpAllowlistService {

    public static final String SETTING_KEY = "security.ip_allowlist";
    public static final int PORTAL_PORT = 9443;
    private static final String FIREWALL_ZONE = "public";
    private static final String PROTECTED_MGMT_CIDR = "10.62.130.0/24";
    private static final int MIN_PREFIX = 16;
    private static final int MAX_PREFIX = 32;

    private static final Pattern RICH_RULE_SOURCE_PATTERN = Pattern.compile(
            "source\\s+address\\s*=\\s*\"([0-9./]+)\"", Pattern.CASE_INSENSITIVE);
    private static final Pattern RICH_RULE_PORT_PATTERN = Pattern.compile(
            "port\\s+port\\s*=\\s*\"9443\"\\s+protocol\\s*=\\s*\"tcp\"", Pattern.CASE_INSENSITIVE);
    private static final Pattern SHORT_24_PATTERN = Pattern.compile(
            "^(\\d{1,3})\\.(\\d{1,3})\\.(\\d{1,3})\\.?$");
    private static final Pattern IPV4_CIDR_PATTERN = Pattern.compile(
            "^(\\d{1,3})\\.(\\d{1,3})\\.(\\d{1,3})\\.(\\d{1,3})(?:/(\\d{1,2}))?$");

    private final JdbcTemplate jdbc;
    private final AuditService auditService;
    private final ObjectMapper mapper = new ObjectMapper();
    private final Object fwLock = new Object();

    public IpAllowlistService(JdbcTemplate jdbc, AuditService auditService) {
        this.jdbc = jdbc;
        this.auditService = auditService;
    }

    public boolean isSuperAdmin(String username) {
        return username != null && "admin".equalsIgnoreCase(username.trim());
    }

    public void requireSuperAdmin(String username) {
        if (!isSuperAdmin(username)) {
            throw new AccessDeniedException("접근 허용 대역 변경은 슈퍼계정(admin)만 수행할 수 있습니다.");
        }
    }

    public IpAllowlistResponse getAllowlist(String username, String clientIp) {
        synchronized (fwLock) {
            return buildResponseLocked(username, normalizeClientIp(clientIp));
        }
    }

    public IpAllowlistResponse addAllowlist(String username, String clientIp, IpAllowlistAddRequest req) {
        requireSuperAdmin(username);
        if (req == null || req.cidr == null || req.cidr.trim().isEmpty()) {
            throw new IllegalArgumentException("허용할 IP 또는 대역을 입력하세요.");
        }
        String normalizedCidr = normalizeAndValidateCidr(req.cidr);
        String memo = req.memo != null ? req.memo.trim() : "";
        if (memo.length() > 120) {
            memo = memo.substring(0, 120);
        }

        synchronized (fwLock) {
            requireFirewalldRunning();
            List<LiveRule> existing = listLivePort9443Rules();
            for (LiveRule r : existing) {
                if (r.normalizedCidr.equals(normalizedCidr)) {
                    throw new IllegalStateException("이미 등록된 접근 허용 대역입니다: " + normalizedCidr);
                }
            }

            String richRule = buildRichRule(normalizedCidr);
            CmdResult addRes = runFirewallCmd("--zone=" + FIREWALL_ZONE, "--permanent", "--add-rich-rule=" + richRule);
            if (addRes.exitCode != 0) {
                throw new IllegalStateException("firewalld 규칙 추가 실패: " + addRes.combinedOutput());
            }
            CmdResult reloadRes = runFirewallCmd("--reload");
            if (reloadRes.exitCode != 0) {
                throw new IllegalStateException("firewalld 리로드 실패: " + reloadRes.combinedOutput());
            }

            List<LiveRule> verified = listLivePort9443Rules();
            boolean present = false;
            for (LiveRule r : verified) {
                if (r.normalizedCidr.equals(normalizedCidr)) {
                    present = true;
                    break;
                }
            }
            if (!present) {
                throw new IllegalStateException("firewalld 리로드 후 규칙 반영 확인에 실패했습니다: " + normalizedCidr);
            }

            Map<String, RuleMeta> metaMap = readMetaMap();
            RuleMeta meta = new RuleMeta();
            meta.memo = memo;
            meta.createdBy = username.trim();
            meta.createdAt = new SimpleDateFormat("yyyy-MM-dd HH:mm:ss").format(new Date());
            metaMap.put(normalizedCidr, meta);
            writeMetaMap(metaMap, username.trim());

            auditService.recordSimple(
                    "CREATE",
                    "Portal",
                    "IpAllowlist",
                    normalizedCidr,
                    "",
                    "",
                    "포트 " + PORTAL_PORT + "/tcp 접근 허용 추가" + (!memo.isEmpty() ? " (" + memo + ")" : ""));

            return buildResponseLocked(username, normalizeClientIp(clientIp));
        }
    }

    public IpAllowlistResponse updateMemo(String username, String clientIp, IpAllowlistMemoRequest req) {
        requireSuperAdmin(username);
        if (req == null || req.cidr == null || req.cidr.trim().isEmpty()) {
            throw new IllegalArgumentException("대상 대역이 지정되지 않았습니다.");
        }
        String normalizedCidr = normalizeAndValidateCidr(req.cidr);
        String memo = req.memo != null ? req.memo.trim() : "";
        if (memo.length() > 120) {
            memo = memo.substring(0, 120);
        }

        synchronized (fwLock) {
            Map<String, RuleMeta> metaMap = readMetaMap();
            RuleMeta meta = metaMap.getOrDefault(normalizedCidr, new RuleMeta());
            meta.memo = memo;
            if (meta.createdBy == null || meta.createdBy.isEmpty()) {
                meta.createdBy = username.trim();
            }
            if (meta.createdAt == null || meta.createdAt.isEmpty()) {
                meta.createdAt = new SimpleDateFormat("yyyy-MM-dd HH:mm:ss").format(new Date());
            }
            metaMap.put(normalizedCidr, meta);
            writeMetaMap(metaMap, username.trim());

            auditService.recordSimple(
                    "UPDATE",
                    "Portal",
                    "IpAllowlist",
                    normalizedCidr,
                    "",
                    "",
                    "접근 허용 대역 메모 수정: " + (!memo.isEmpty() ? memo : "(비움)"));

            return buildResponseLocked(username, normalizeClientIp(clientIp));
        }
    }

    public IpAllowlistResponse removeAllowlist(String username, String clientIp, IpAllowlistRemoveRequest req) {
        requireSuperAdmin(username);
        if (req == null || req.cidr == null || req.cidr.trim().isEmpty()) {
            throw new IllegalArgumentException("삭제할 대역을 지정하세요.");
        }
        String normalizedCidr = normalizeAndValidateCidr(req.cidr);
        String cleanClientIp = normalizeClientIp(clientIp);

        synchronized (fwLock) {
            requireFirewalldRunning();
            List<LiveRule> existing = listLivePort9443Rules();
            LiveRule target = null;
            for (LiveRule r : existing) {
                if (r.normalizedCidr.equals(normalizedCidr)) {
                    target = r;
                    break;
                }
            }
            if (target == null) {
                throw new IllegalArgumentException("firewalld에서 해당 대역을 찾을 수 없습니다: " + normalizedCidr);
            }
            if (existing.size() <= 1) {
                throw new IllegalStateException("최소 1개 이상의 접근 허용 대역은 유지해야 합니다.");
            }
            if (PROTECTED_MGMT_CIDR.equals(target.normalizedCidr)) {
                throw new IllegalStateException("서버 관리 대역(" + PROTECTED_MGMT_CIDR + ")은 보호되어 삭제할 수 없습니다.");
            }
            if (!cleanClientIp.isEmpty() && !isLocalhost(cleanClientIp) && isIpInCidr(cleanClientIp, target.normalizedCidr)) {
                boolean coveredByAnother = false;
                for (LiveRule other : existing) {
                    if (!other.normalizedCidr.equals(target.normalizedCidr) && isIpInCidr(cleanClientIp, other.normalizedCidr)) {
                        coveredByAnother = true;
                        break;
                    }
                }
                if (!coveredByAnother) {
                    throw new IllegalStateException(
                            "현재 접속 중인 IP(" + cleanClientIp + ")가 포함된 유일한 대역이므로 삭제할 수 없습니다.");
                }
            }

            String richRule = (target.rawLine != null && !target.rawLine.isEmpty())
                    ? target.rawLine
                    : buildRichRule(target.rawSource);
            CmdResult rmRes = runFirewallCmd("--zone=" + FIREWALL_ZONE, "--permanent", "--remove-rich-rule=" + richRule);
            if (rmRes.exitCode != 0) {
                throw new IllegalStateException("firewalld 규칙 삭제 실패: " + rmRes.combinedOutput());
            }
            CmdResult reloadRes = runFirewallCmd("--reload");
            if (reloadRes.exitCode != 0) {
                throw new IllegalStateException("firewalld 리로드 실패: " + reloadRes.combinedOutput());
            }

            Map<String, RuleMeta> metaMap = readMetaMap();
            RuleMeta removedMeta = metaMap.remove(normalizedCidr);
            writeMetaMap(metaMap, username.trim());

            String memoDetail = (removedMeta != null && removedMeta.memo != null && !removedMeta.memo.isEmpty())
                    ? " (" + removedMeta.memo + ")"
                    : "";
            auditService.recordSimple(
                    "DELETE",
                    "Portal",
                    "IpAllowlist",
                    normalizedCidr,
                    "",
                    "",
                    "포트 " + PORTAL_PORT + "/tcp 접근 허용 삭제" + memoDetail);

            return buildResponseLocked(username, cleanClientIp);
        }
    }

    private IpAllowlistResponse buildResponseLocked(String username, String cleanClientIp) {
        IpAllowlistResponse resp = new IpAllowlistResponse();
        resp.port = PORTAL_PORT;
        resp.zone = FIREWALL_ZONE;
        resp.clientIp = cleanClientIp;
        resp.canManage = isSuperAdmin(username);

        CmdResult stateRes = runFirewallCmd("--state");
        resp.firewalldActive = stateRes.exitCode == 0
                && stateRes.stdout.trim().toLowerCase(Locale.ROOT).contains("running");
        if (!resp.firewalldActive) {
            resp.error = "firewalld 상태를 확인할 수 없습니다: " + stateRes.combinedOutput();
            return resp;
        }

        List<LiveRule> liveRules = listLivePort9443Rules();
        Map<String, RuleMeta> metaMap = readMetaMap();

        for (LiveRule r : liveRules) {
            IpAllowlistEntryDto dto = new IpAllowlistEntryDto();
            dto.cidr = r.normalizedCidr;
            dto.rawSource = r.rawSource;

            RuleMeta meta = metaMap.get(r.normalizedCidr);
            if (meta != null) {
                dto.memo = meta.memo != null ? meta.memo : "";
                dto.createdBy = meta.createdBy != null ? meta.createdBy : "";
                dto.createdAt = meta.createdAt != null ? meta.createdAt : "";
            } else if (PROTECTED_MGMT_CIDR.equals(r.normalizedCidr)) {
                dto.memo = "서버 관리 대역";
            }

            boolean containsClient = !cleanClientIp.isEmpty()
                    && !isLocalhost(cleanClientIp)
                    && isIpInCidr(cleanClientIp, r.normalizedCidr);
            dto.containsClientIp = containsClient;

            if (PROTECTED_MGMT_CIDR.equals(r.normalizedCidr)) {
                dto.protectedRule = true;
                dto.protectedReason = "서버 관리 대역 보호";
            } else if (liveRules.size() <= 1) {
                dto.protectedRule = true;
                dto.protectedReason = "최소 1개 대역 유지";
            } else if (containsClient) {
                boolean coveredByOther = false;
                for (LiveRule other : liveRules) {
                    if (!other.normalizedCidr.equals(r.normalizedCidr) && isIpInCidr(cleanClientIp, other.normalizedCidr)) {
                        coveredByOther = true;
                        break;
                    }
                }
                if (!coveredByOther) {
                    dto.protectedRule = true;
                    dto.protectedReason = "현재 접속 IP 보호";
                }
            }
            resp.entries.add(dto);
        }

        Collections.sort(resp.entries, (a, b) -> {
            if (PROTECTED_MGMT_CIDR.equals(a.cidr) != PROTECTED_MGMT_CIDR.equals(b.cidr)) {
                return PROTECTED_MGMT_CIDR.equals(a.cidr) ? -1 : 1;
            }
            return Long.compare(cidrSortKey(a.cidr), cidrSortKey(b.cidr));
        });
        return resp;
    }

    private void requireFirewalldRunning() {
        CmdResult state = runFirewallCmd("--state");
        if (state.exitCode != 0 || !state.stdout.trim().toLowerCase(Locale.ROOT).contains("running")) {
            throw new IllegalStateException("firewalld가 실행 중이지 않아 변경할 수 없습니다: " + state.combinedOutput());
        }
    }

    private List<LiveRule> listLivePort9443Rules() {
        CmdResult res = runFirewallCmd("--zone=" + FIREWALL_ZONE, "--list-rich-rules");
        if (res.exitCode != 0) {
            throw new IllegalStateException("firewalld 규칙 조회 실패: " + res.combinedOutput());
        }
        Map<String, LiveRule> dedup = new LinkedHashMap<>();
        String[] lines = res.stdout.split("\\r?\\n");
        for (String line : lines) {
            String trimmed = line.trim();
            if (trimmed.isEmpty()) continue;
            if (!trimmed.toLowerCase(Locale.ROOT).contains("accept")) continue;
            if (!RICH_RULE_PORT_PATTERN.matcher(trimmed).find()) continue;
            Matcher m = RICH_RULE_SOURCE_PATTERN.matcher(trimmed);
            if (!m.find()) continue;
            String rawSrc = m.group(1).trim();
            try {
                String norm = normalizeAndValidateCidr(rawSrc, true);
                dedup.putIfAbsent(norm, new LiveRule(rawSrc, norm, trimmed));
            } catch (IllegalArgumentException ignored) {
                // Skip non-IPv4 / malformed external entries safely
            }
        }
        return new ArrayList<>(dedup.values());
    }

    private static String buildRichRule(String source) {
        return "rule family=\"ipv4\" source address=\"" + source + "\" port port=\"" + PORTAL_PORT + "\" protocol=\"tcp\" accept";
    }

    public static String normalizeAndValidateCidr(String raw) {
        return normalizeAndValidateCidr(raw, false);
    }

    private static String normalizeAndValidateCidr(String raw, boolean allowExistingWidePrefix) {
        if (raw == null) {
            throw new IllegalArgumentException("IP 또는 대역을 입력하세요.");
        }
        String s = raw.trim();
        if (s.isEmpty()) {
            throw new IllegalArgumentException("IP 또는 대역을 입력하세요.");
        }

        Matcher shortM = SHORT_24_PATTERN.matcher(s);
        if (shortM.matches()) {
            s = shortM.group(1) + "." + shortM.group(2) + "." + shortM.group(3) + ".0/24";
        }

        Matcher m = IPV4_CIDR_PATTERN.matcher(s);
        if (!m.matches()) {
            throw new IllegalArgumentException("올바른 IPv4 또는 CIDR 형식이 아닙니다. (예: 10.62.136 또는 10.62.136.0/24)");
        }

        long ipVal = 0L;
        for (int i = 1; i <= 4; i++) {
            int oct = Integer.parseInt(m.group(i));
            if (oct < 0 || oct > 255) {
                throw new IllegalArgumentException("IPv4 옥텟은 0~255 범위여야 합니다: " + s);
            }
            ipVal = (ipVal << 8) | (oct & 0xFFL);
        }

        int prefix = m.group(5) != null ? Integer.parseInt(m.group(5)) : 32;
        if (!allowExistingWidePrefix && (prefix < MIN_PREFIX || prefix > MAX_PREFIX)) {
            throw new IllegalArgumentException(
                    "서브넷 마스크는 /" + MIN_PREFIX + " ~ /" + MAX_PREFIX + " 범위만 허용됩니다.");
        }
        if (prefix < 0 || prefix > 32) {
            throw new IllegalArgumentException("유효하지 않은 서브넷 마스크입니다: /" + prefix);
        }

        int firstOctet = (int) ((ipVal >>> 24) & 0xFFL);
        if (!allowExistingWidePrefix && (firstOctet == 0 || firstOctet == 127 || firstOctet >= 224)) {
            throw new IllegalArgumentException("루프백(127.x), 0.x, 멀티캐스트(224+) 대역은 등록할 수 없습니다.");
        }

        long mask = prefix == 0 ? 0L : ((0xFFFFFFFFL << (32 - prefix)) & 0xFFFFFFFFL);
        long network = ipVal & mask;
        return formatIpv4(network) + "/" + prefix;
    }

    public static boolean isIpInCidr(String ipStr, String cidr) {
        try {
            long ip = parseIpv4Strict(ipStr);
            String[] parts = cidr.split("/", 2);
            long net = parseIpv4Strict(parts[0]);
            int prefix = parts.length == 2 ? Integer.parseInt(parts[1]) : 32;
            long mask = prefix == 0 ? 0L : ((0xFFFFFFFFL << (32 - prefix)) & 0xFFFFFFFFL);
            return (ip & mask) == (net & mask);
        } catch (Exception ex) {
            return false;
        }
    }

    private static long parseIpv4Strict(String ip) {
        String[] parts = ip.trim().split("\\.");
        if (parts.length != 4) throw new IllegalArgumentException("Invalid IPv4");
        long val = 0L;
        for (int i = 0; i < 4; i++) {
            int oct = Integer.parseInt(parts[i]);
            if (oct < 0 || oct > 255) throw new IllegalArgumentException("Invalid octet");
            val = (val << 8) | (oct & 0xFFL);
        }
        return val;
    }

    private static String formatIpv4(long val) {
        return ((val >>> 24) & 0xFFL) + "."
                + ((val >>> 16) & 0xFFL) + "."
                + ((val >>> 8) & 0xFFL) + "."
                + (val & 0xFFL);
    }

    private static long cidrSortKey(String cidr) {
        try {
            String[] parts = cidr.split("/", 2);
            return parseIpv4Strict(parts[0]);
        } catch (Exception ex) {
            return Long.MAX_VALUE;
        }
    }

    private static String normalizeClientIp(String raw) {
        if (raw == null) return "";
        String s = raw.trim();
        if (s.contains(",")) {
            s = s.split(",", 2)[0].trim();
        }
        if (s.startsWith("::ffff:")) {
            s = s.substring(7);
        }
        return s;
    }

    private static boolean isLocalhost(String ip) {
        return "127.0.0.1".equals(ip) || "::1".equals(ip) || "0:0:0:0:0:0:0:1".equals(ip);
    }

    private CmdResult runFirewallCmd(String... args) {
        List<String> cmd = new ArrayList<>();
        cmd.add("firewall-cmd");
        Collections.addAll(cmd, args);
        Process proc = null;
        try {
            ProcessBuilder pb = new ProcessBuilder(cmd);
            final Process started = pb.start();
            proc = started;
            ByteArrayOutputStream outBuf = new ByteArrayOutputStream();
            ByteArrayOutputStream errBuf = new ByteArrayOutputStream();
            Thread tOut = new Thread(() -> copyQuiet(started.getInputStream(), outBuf));
            Thread tErr = new Thread(() -> copyQuiet(started.getErrorStream(), errBuf));
            tOut.start();
            tErr.start();
            boolean finished = started.waitFor(15, TimeUnit.SECONDS);
            if (!finished) {
                started.destroyForcibly();
                return new CmdResult(-1, "", "firewall-cmd 실행 시간 초과 (15s)");
            }
            tOut.join(2000);
            tErr.join(2000);
            return new CmdResult(
                    started.exitValue(),
                    new String(outBuf.toByteArray(), StandardCharsets.UTF_8),
                    new String(errBuf.toByteArray(), StandardCharsets.UTF_8));
        } catch (Exception ex) {
            return new CmdResult(-1, "", ex.getMessage() != null ? ex.getMessage() : "firewall-cmd 실행 실패");
        } finally {
            if (proc != null) {
                proc.destroy();
            }
        }
    }

    private static void copyQuiet(InputStream in, ByteArrayOutputStream dst) {
        try {
            byte[] buf = new byte[1024];
            int n;
            while ((n = in.read(buf)) >= 0) {
                dst.write(buf, 0, n);
            }
        } catch (Exception ignored) {
        }
    }

    private Map<String, RuleMeta> readMetaMap() {
        Map<String, RuleMeta> out = new LinkedHashMap<>();
        try {
            List<String> rows = jdbc.query(
                    "SELECT setting_value::text FROM portal_settings WHERE setting_key = ?",
                    (rs, rn) -> rs.getString(1),
                    SETTING_KEY);
            if (rows.isEmpty() || rows.get(0) == null || rows.get(0).trim().isEmpty()) {
                return out;
            }
            Map<String, RuleMeta> parsed = mapper.readValue(
                    rows.get(0),
                    new TypeReference<LinkedHashMap<String, RuleMeta>>() {});
            if (parsed != null) {
                out.putAll(parsed);
            }
        } catch (Exception ignored) {
        }
        return out;
    }

    private void writeMetaMap(Map<String, RuleMeta> map, String actor) {
        try {
            String json = mapper.writeValueAsString(map);
            jdbc.update(
                    "INSERT INTO portal_settings (setting_key, setting_value, updated_by, updated_at) "
                    + "VALUES (?, ?::jsonb, ?, NOW()) "
                    + "ON CONFLICT (setting_key) DO UPDATE SET "
                    + "setting_value = EXCLUDED.setting_value, updated_by = EXCLUDED.updated_by, updated_at = NOW()",
                    SETTING_KEY, json, actor != null ? actor : "");
        } catch (Exception ex) {
            throw new IllegalStateException("허용 대역 메타데이터 저장 실패: " + ex.getMessage(), ex);
        }
    }

    private static class LiveRule {
        final String rawSource;
        final String normalizedCidr;
        final String rawLine;

        LiveRule(String rawSource, String normalizedCidr, String rawLine) {
            this.rawSource = rawSource;
            this.normalizedCidr = normalizedCidr;
            this.rawLine = rawLine;
        }
    }

    private static class CmdResult {
        final int exitCode;
        final String stdout;
        final String stderr;

        CmdResult(int exitCode, String stdout, String stderr) {
            this.exitCode = exitCode;
            this.stdout = stdout != null ? stdout : "";
            this.stderr = stderr != null ? stderr : "";
        }

        String combinedOutput() {
            String e = stderr.trim();
            String o = stdout.trim();
            if (!e.isEmpty() && !o.isEmpty()) return e + " / " + o;
            return !e.isEmpty() ? e : o;
        }
    }

    public static class RuleMeta {
        public String memo = "";
        public String createdBy = "";
        public String createdAt = "";
    }
}
