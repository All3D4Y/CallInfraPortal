package com.gcti.portal.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.gcti.portal.dto.ApDtos.ApAgentCreateItem;
import com.gcti.portal.dto.ApDtos.ApAgentDto;
import com.gcti.portal.dto.ApDtos.ApAgentUpdateItem;
import com.gcti.portal.dto.ApDtos.ApBatchCreateRequest;
import com.gcti.portal.dto.ApDtos.ApBatchCreateResponse;
import com.gcti.portal.dto.ApDtos.ApBatchDeleteRequest;
import com.gcti.portal.dto.ApDtos.ApBatchDeleteResponse;
import com.gcti.portal.dto.ApDtos.ApBatchResultItem;
import com.gcti.portal.dto.ApDtos.ApBatchUpdateRequest;
import com.gcti.portal.dto.ApDtos.ApCapabilitiesDto;
import com.gcti.portal.dto.ApDtos.ApCenterOptionDto;
import com.gcti.portal.dto.ApDtos.ApContextResponse;
import com.gcti.portal.dto.ApDtos.ApCtiDto;
import com.gcti.portal.dto.ApDtos.ApOptionDto;
import com.gcti.portal.dto.ApDtos.ApOverrideDto;
import com.gcti.portal.dto.ApDtos.ApRegistryDeleteRequest;
import com.gcti.portal.dto.ApDtos.ApRegistryEntryDto;
import com.gcti.portal.dto.ApDtos.ApRegistryResponse;
import com.gcti.portal.dto.ApDtos.ApRegistrySaveRequest;
import com.gcti.portal.dto.ApDtos.ApResetPasswordRequest;
import com.gcti.portal.dto.ApDtos.ApTestRequest;
import com.gcti.portal.dto.ApDtos.ApTestResponse;
import com.gcti.portal.dto.DialPlanDtos.CustomerDto;
import com.gcti.portal.dto.DialPlanDtos.DialPlanCenterDto;
import com.gcti.portal.dto.DialPlanDtos.DialPlanDatabaseDto;
import com.gcti.portal.psdk.CustomerCatalogService;
import com.gcti.portal.service.MediaHttpSupport.HttpResult;
import com.gcti.portal.service.MediaHttpSupport.SessionClient;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.stereotype.Service;

/**
 * LBUcess Omni AP integration client & provisioning orchestrator:
 * - Resolves DialPlan apUrl -> API Base URL (:12xxx -> :14xxx / 12291 -> nile-ap)
 * - Detects per-AP bundle DTO schema (clientIp array vs string, optional fields, 2FA status)
 * - Manages encrypted credentials and automatic ! <-> !! password expiry rotation
 * - Runs CTI registration (/api/cti/create) prior to agent user creation (/api/agents/create)
 */
@Service
public class ApProvisionService {

    public static final String SETTINGS_KEY = "ap.config";
    public static final String REGISTRY_KEY = "ap.registry";
    public static final String SECRETS_KEY = "ap.secrets";
    public static final String CRYPTO_DOMAIN = "ap:";

    private static final String DEFAULT_USERNAME = "UP001";
    private static final String DEFAULT_DN_FALLBACK = "00000";
    private static final long BUNDLE_CACHE_TTL_MS = 10 * 60_000L;

    private static final Pattern RX_MAIN_CHUNK = Pattern.compile("static/js/(main\\.[^\"']+\\.js)");
    private static final Pattern RX_CLIENT_IP_INIT = Pattern.compile("agentEmpNo:\"\",clientIp:(\\[\\]|\"\")");
    private static final Pattern RX_CLIENT_IP_EDIT_ARRAY = Pattern.compile("r\\.split\\(\"#\"\\)|\\.split\\(\"#\"\\)");
    private static final Pattern RX_PAYLOAD_BLOCK = Pattern.compile("agentChatBotId:.*?uiSetting:");
    private static final Pattern RX_BASE_URL = Pattern.compile("defaults\\.baseURL\\s*=\\s*[\"'](https?://[^\"']+)[\"']|baseURL\\s*:\\s*[\"'](https?://[^\"']+)[\"']");
    private static final Pattern RX_HEX_UNICODE = Pattern.compile("\\\\u([0-9a-fA-F]{4})");

    private final PortalSecretService secretService;
    private final DialPlanService dialPlanService;
    private final CustomerCatalogService customerCatalog;
    private final AuditService auditService;
    private final Map<String, CachedBundleMeta> bundleCache = new ConcurrentHashMap<>();

    public ApProvisionService(
            PortalSecretService secretService,
            DialPlanService dialPlanService,
            CustomerCatalogService customerCatalog,
            AuditService auditService) {
        this.secretService = secretService;
        this.dialPlanService = dialPlanService;
        this.customerCatalog = customerCatalog;
        this.auditService = auditService;
    }

    private static class CachedBundleMeta {
        final String apiBase;
        final ApCapabilitiesDto capabilities;
        final long fetchedAtMs;

        CachedBundleMeta(String apiBase, ApCapabilitiesDto capabilities) {
            this.apiBase = apiBase;
            this.capabilities = capabilities;
            this.fetchedAtMs = System.currentTimeMillis();
        }
    }

    public static class ApRuntimeConfig {
        public boolean enabled = true;
        public String defaultUsername = DEFAULT_USERNAME;
        public String defaultPassword = "";
        public String secondaryPassword = "";
        public boolean autoRotatePassword = true;
        public boolean trustSelfSigned = true;
        public String defaultDnFallback = DEFAULT_DN_FALLBACK;
        public List<ApOverrideDto> overrides = new ArrayList<>();
        public List<ApRegistryEntryDto> registryEntries = new ArrayList<>();
        public boolean hasDefaultPassword;
        public boolean hasSecondaryPassword;
        public boolean configured;
    }

    private static class ResolvedTarget {
        String webUrl = "";
        String apiBaseUrl = "";
        boolean enabled = true;
        String skipReason = "";
        String username = "";
        String primaryPassword = "";
    }

    public static class ApSyncTarget {
        public String webUrl = "";
        public String primaryCustomer = "";
        public List<String> centers = new ArrayList<>();
    }

    private static class AuthResult {
        final String webUrl;
        final String apiBase;
        final String username;
        final String token;
        final boolean rotated;
        final ApCapabilitiesDto capabilities;

        AuthResult(String webUrl, String apiBase, String username, String token, boolean rotated, ApCapabilitiesDto capabilities) {
            this.webUrl = webUrl;
            this.apiBase = apiBase;
            this.username = username;
            this.token = token;
            this.rotated = rotated;
            this.capabilities = capabilities;
        }
    }

    // ==================== Settings & Secrets Persistence ====================

    public void saveSecretsFromSettingsMap(Map<String, Object> configMap) {
        if (configMap == null) return;
        Map<String, String> existing = secretService.readSecretMap(SECRETS_KEY);
        boolean changed = false;

        configMap.remove("hasDefaultPassword");
        configMap.remove("hasSecondaryPassword");
        configMap.remove("configured");
        configMap.remove("rotatedCount");

        if (Boolean.TRUE.equals(configMap.remove("clearDefaultPassword"))) {
            existing.remove("defaultPasswordEnc");
            changed = true;
        }
        Object rawDef = configMap.remove("defaultPassword");
        if (rawDef != null && !str(rawDef).isEmpty()) {
            existing.put("defaultPasswordEnc", secretService.encryptSecret(CRYPTO_DOMAIN, String.valueOf(rawDef)));
            changed = true;
        }

        if (Boolean.TRUE.equals(configMap.remove("clearSecondaryPassword"))) {
            existing.remove("secondaryPasswordEnc");
            changed = true;
        }
        Object rawSec = configMap.remove("secondaryPassword");
        if (rawSec != null && !str(rawSec).isEmpty()) {
            existing.put("secondaryPasswordEnc", secretService.encryptSecret(CRYPTO_DOMAIN, String.valueOf(rawSec)));
            changed = true;
        }

        Object ovRaw = configMap.get("overrides");
        if (ovRaw instanceof List) {
            List<Map<String, Object>> cleaned = new ArrayList<>();
            for (Object item : (List<?>) ovRaw) {
                if (!(item instanceof Map)) continue;
                Map<?, ?> src = (Map<?, ?>) item;
                String cust = str(src.get("customerName"));
                String url = normalizeWebUrl(str(src.get("overrideApUrl")));
                if (cust.isEmpty() && url.isEmpty()) continue;

                String key = overrideSecretKey(cust, url);
                if (Boolean.TRUE.equals(src.get("clearPassword"))) {
                    existing.remove(key);
                    changed = true;
                }
                Object opw = src.get("password");
                if (opw != null && !String.valueOf(opw).isEmpty()) {
                    existing.put(key, secretService.encryptSecret(CRYPTO_DOMAIN, String.valueOf(opw)));
                    changed = true;
                }

                Map<String, Object> row = new LinkedHashMap<>();
                row.put("customerName", cust);
                row.put("enabled", !Boolean.FALSE.equals(src.get("enabled")));
                row.put("overrideApUrl", url);
                row.put("username", str(src.get("username")));
                row.put("notes", str(src.get("notes")));
                cleaned.add(row);
            }
            configMap.put("overrides", cleaned);
        }

        if (changed) {
            secretService.writeSecretMap(SECRETS_KEY, existing);
        }
    }

    public void enrichSettingsView(Map<String, Object> apMap) {
        if (apMap == null) return;
        ApRuntimeConfig cfg = loadConfig();
        apMap.put("enabled", cfg.enabled);
        apMap.put("defaultUsername", cfg.defaultUsername);
        apMap.put("autoRotatePassword", cfg.autoRotatePassword);
        apMap.put("trustSelfSigned", cfg.trustSelfSigned);
        apMap.put("defaultDnFallback", cfg.defaultDnFallback);
        apMap.put("hasDefaultPassword", cfg.hasDefaultPassword);
        apMap.put("hasSecondaryPassword", cfg.hasSecondaryPassword);
        apMap.put("configured", cfg.configured);

        Map<String, String> secrets = secretService.readSecretMap(SECRETS_KEY);
        int rotatedCount = 0;
        for (String k : secrets.keySet()) {
            if (k.startsWith("activeByUrl::")) rotatedCount++;
        }
        apMap.put("rotatedCount", rotatedCount);

        List<Map<String, Object>> enrichedOv = new ArrayList<>();
        for (ApOverrideDto ov : cfg.overrides) {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("customerName", ov.customerName);
            row.put("enabled", ov.enabled);
            row.put("overrideApUrl", ov.overrideApUrl);
            row.put("username", ov.username);
            row.put("hasPassword", ov.hasPassword);
            row.put("notes", ov.notes);
            enrichedOv.add(row);
        }
        apMap.put("overrides", enrichedOv);
    }

    public ApRuntimeConfig loadConfig() {
        Map<String, Object> m = secretService.readSettingMap(SETTINGS_KEY);
        Map<String, String> secrets = secretService.readSecretMap(SECRETS_KEY);

        ApRuntimeConfig cfg = new ApRuntimeConfig();
        cfg.enabled = m.isEmpty() || !Boolean.FALSE.equals(m.get("enabled"));
        cfg.defaultUsername = strOr(m.get("defaultUsername"), DEFAULT_USERNAME);
        cfg.autoRotatePassword = m.isEmpty() || !Boolean.FALSE.equals(m.get("autoRotatePassword"));
        cfg.trustSelfSigned = m.isEmpty() || !Boolean.FALSE.equals(m.get("trustSelfSigned"));
        cfg.defaultDnFallback = strOr(m.get("defaultDnFallback"), DEFAULT_DN_FALLBACK);

        cfg.defaultPassword = secretService.decryptSecret(CRYPTO_DOMAIN, secrets.get("defaultPasswordEnc"));
        cfg.secondaryPassword = secretService.decryptSecret(CRYPTO_DOMAIN, secrets.get("secondaryPasswordEnc"));
        cfg.hasDefaultPassword = !cfg.defaultPassword.isEmpty();
        cfg.hasSecondaryPassword = !cfg.secondaryPassword.isEmpty();
        cfg.configured = !cfg.defaultUsername.isEmpty() && cfg.hasDefaultPassword;

        Object ovRaw = m.get("overrides");
        if (ovRaw instanceof List) {
            for (Object item : (List<?>) ovRaw) {
                if (!(item instanceof Map)) continue;
                Map<?, ?> src = (Map<?, ?>) item;
                ApOverrideDto ov = new ApOverrideDto();
                ov.customerName = str(src.get("customerName"));
                ov.enabled = !Boolean.FALSE.equals(src.get("enabled"));
                ov.overrideApUrl = normalizeWebUrl(str(src.get("overrideApUrl")));
                ov.username = str(src.get("username"));
                ov.notes = str(src.get("notes"));
                String k = overrideSecretKey(ov.customerName, ov.overrideApUrl);
                ov.hasPassword = notEmpty(secrets.get(k));
                cfg.overrides.add(ov);
            }
        }
        cfg.registryEntries = loadStoredRegistryEntries(secrets);
        return cfg;
    }

    private List<ApRegistryEntryDto> loadStoredRegistryEntries(Map<String, String> secrets) {
        Map<String, Object> regMap = secretService.readSettingMap(REGISTRY_KEY);
        Object raw = regMap.get("entries");
        List<ApRegistryEntryDto> out = new ArrayList<>();
        if (!(raw instanceof List)) return out;
        for (Object item : (List<?>) raw) {
            if (!(item instanceof Map)) continue;
            Map<?, ?> src = (Map<?, ?>) item;
            String webUrl = normalizeWebUrl(str(src.get("webUrl")));
            if (webUrl.isEmpty()) continue;
            ApRegistryEntryDto e = new ApRegistryEntryDto();
            e.webUrl = webUrl;
            e.displayUrl = strOr(src.get("displayUrl"), webUrl);
            e.apiBaseUrl = MediaHttpSupport.normalizeBaseUrl(str(src.get("apiBaseUrl")));
            e.label = str(src.get("label"));
            e.enabled = !Boolean.FALSE.equals(src.get("enabled"));
            e.username = str(src.get("username"));
            e.notes = str(src.get("notes"));
            e.explicitEntry = true;
            Object cRaw = src.get("centers");
            if (cRaw instanceof List) {
                Set<String> seenC = new LinkedHashSet<>();
                for (Object cObj : (List<?>) cRaw) {
                    String cn = str(cObj);
                    if (!cn.isEmpty() && seenC.add(cn.toLowerCase(Locale.ROOT))) {
                        e.centers.add(cn);
                    }
                }
            }
            e.hasPassword = notEmpty(secrets.get(registrySecretKey(webUrl)));
            e.hasCustomAuth = !e.username.isEmpty() || e.hasPassword;
            out.add(e);
        }
        return out;
    }

    private void saveStoredRegistryEntries(List<ApRegistryEntryDto> entries) {
        List<Map<String, Object>> cleaned = new ArrayList<>();
        for (ApRegistryEntryDto e : entries) {
            if (e == null || str(e.webUrl).isEmpty()) continue;
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("webUrl", normalizeWebUrl(e.webUrl));
            row.put("displayUrl", strOr(e.displayUrl, normalizeWebUrl(e.webUrl)));
            row.put("apiBaseUrl", MediaHttpSupport.normalizeBaseUrl(e.apiBaseUrl));
            row.put("label", str(e.label));
            row.put("enabled", e.enabled);
            row.put("username", str(e.username));
            row.put("notes", str(e.notes));
            row.put("centers", e.centers != null ? e.centers : Collections.emptyList());
            cleaned.add(row);
        }
        Map<String, Object> doc = new LinkedHashMap<>();
        doc.put("entries", cleaned);
        secretService.writeSettingMap(REGISTRY_KEY, doc, auditService.currentUsername());
    }

    // ==================== AP Registry CRUD (Multi-Center Shared AP Support) ====================

    public ApRegistryResponse getRegistry() {
        ApRuntimeConfig cfg = loadConfig();
        Map<String, String> secrets = secretService.readSecretMap(SECRETS_KEY);
        Set<String> rotatedApiBases = new HashSet<>();
        for (String k : secrets.keySet()) {
            if (k.startsWith("activeByUrl::")) {
                String rest = k.substring("activeByUrl::".length());
                int idx = rest.lastIndexOf("::");
                rotatedApiBases.add((idx > 0 ? rest.substring(0, idx) : rest).toLowerCase(Locale.ROOT));
            }
        }

        // 1. Collect all active centers (DialPlan + CustomerCatalog)
        Map<String, ApCenterOptionDto> centerOptionByLower = new LinkedHashMap<>();
        Map<String, String> dialPlanDisplayUrlByNorm = new LinkedHashMap<>();
        Map<String, List<String>> dialPlanCentersByNorm = new LinkedHashMap<>();

        DialPlanDatabaseDto db = dialPlanService.loadDatabase();
        if (db != null && db.centers != null) {
            for (DialPlanCenterDto c : db.centers) {
                if (c == null || "closed".equalsIgnoreCase(c.status)) continue;
                String name = !str(c.cmCustomerName).isEmpty() ? str(c.cmCustomerName) : str(c.project);
                if (name.isEmpty()) continue;
                String lower = name.toLowerCase(Locale.ROOT);
                ApCenterOptionDto opt = centerOptionByLower.get(lower);
                if (opt == null) {
                    opt = new ApCenterOptionDto();
                    opt.name = name;
                    opt.location = str(c.location);
                    opt.inDialPlan = true;
                    centerOptionByLower.put(lower, opt);
                } else if (opt.location.isEmpty() && !str(c.location).isEmpty()) {
                    opt.location = str(c.location);
                }
                String rawUrl = str(c.apUrl);
                String normUrl = normalizeWebUrl(rawUrl);
                if (!normUrl.isEmpty()) {
                    if (opt.currentApUrl.isEmpty()) opt.currentApUrl = normUrl;
                    String normKey = normUrl.toLowerCase(Locale.ROOT);
                    dialPlanDisplayUrlByNorm.putIfAbsent(normKey, rawUrl);
                    List<String> list = dialPlanCentersByNorm.computeIfAbsent(normKey, k -> new ArrayList<>());
                    if (list.stream().noneMatch(x -> x.equalsIgnoreCase(name))) {
                        list.add(name);
                    }
                }
            }
        }

        for (CustomerDto c : customerCatalog.loadAllDtos()) {
            if (c == null || str(c.name).isEmpty()) continue;
            String name = str(c.name);
            String lower = name.toLowerCase(Locale.ROOT);
            if (!centerOptionByLower.containsKey(lower)) {
                ApCenterOptionDto opt = new ApCenterOptionDto();
                opt.name = name;
                opt.location = str(c.floor);
                opt.inDialPlan = false;
                centerOptionByLower.put(lower, opt);
            }
        }

        // 2. Build unified entries map keyed by normalized webUrl (lowercase)
        Map<String, ApRegistryEntryDto> byNormUrl = new LinkedHashMap<>();

        // 2a. Seed from DialPlan AP URLs
        for (Map.Entry<String, List<String>> de : dialPlanCentersByNorm.entrySet()) {
            String normKey = de.getKey();
            String disp = dialPlanDisplayUrlByNorm.getOrDefault(normKey, normKey);
            String norm = normalizeWebUrl(disp);
            ApRegistryEntryDto entry = new ApRegistryEntryDto();
            entry.webUrl = norm;
            entry.displayUrl = disp;
            entry.enabled = true;
            entry.centers.addAll(de.getValue());
            byNormUrl.put(normKey, entry);
        }

        // 2b. Overlay explicit ap.registry entries
        for (ApRegistryEntryDto stored : cfg.registryEntries) {
            String normKey = normalizeWebUrl(stored.webUrl).toLowerCase(Locale.ROOT);
            if (normKey.isEmpty()) continue;
            ApRegistryEntryDto entry = byNormUrl.get(normKey);
            if (entry == null) {
                entry = new ApRegistryEntryDto();
                entry.webUrl = normalizeWebUrl(stored.webUrl);
                entry.displayUrl = strOr(stored.displayUrl, entry.webUrl);
                byNormUrl.put(normKey, entry);
            } else if (!str(stored.displayUrl).isEmpty()) {
                entry.displayUrl = stored.displayUrl;
            }
            entry.apiBaseUrl = str(stored.apiBaseUrl);
            entry.label = str(stored.label);
            entry.enabled = stored.enabled;
            entry.username = str(stored.username);
            entry.hasPassword = stored.hasPassword;
            entry.notes = str(stored.notes);
            entry.explicitEntry = true;
            for (String cn : stored.centers) {
                if (entry.centers.stream().noneMatch(x -> x.equalsIgnoreCase(cn))) {
                    entry.centers.add(cn);
                }
                ApCenterOptionDto opt = centerOptionByLower.get(cn.toLowerCase(Locale.ROOT));
                if (opt != null && opt.currentApUrl.isEmpty()) {
                    opt.currentApUrl = entry.webUrl;
                }
            }
        }

        // 2c. Overlay legacy ap.config overrides (preserves existing exclusions & UP004 etc.)
        for (ApOverrideDto ov : cfg.overrides) {
            if (ov == null) continue;
            String cname = str(ov.customerName);
            String ovUrl = normalizeWebUrl(ov.overrideApUrl);
            ApRegistryEntryDto matched = null;
            if (!ovUrl.isEmpty()) {
                matched = byNormUrl.get(ovUrl.toLowerCase(Locale.ROOT));
                if (matched == null) {
                    matched = new ApRegistryEntryDto();
                    matched.webUrl = ovUrl;
                    matched.displayUrl = ovUrl;
                    byNormUrl.put(ovUrl.toLowerCase(Locale.ROOT), matched);
                }
                if (!cname.isEmpty() && matched.centers.stream().noneMatch(x -> x.equalsIgnoreCase(cname))) {
                    matched.centers.add(cname);
                }
            } else if (!cname.isEmpty()) {
                for (ApRegistryEntryDto cand : byNormUrl.values()) {
                    if (cand.centers.stream().anyMatch(x -> x.equalsIgnoreCase(cname))) {
                        matched = cand;
                        break;
                    }
                }
            }
            if (matched != null && !matched.explicitEntry) {
                if (!ov.enabled) matched.enabled = false;
                if (matched.username.isEmpty() && !ov.username.isEmpty()) matched.username = ov.username;
                if (!matched.hasPassword && ov.hasPassword) matched.hasPassword = true;
                if (matched.notes.isEmpty() && !ov.notes.isEmpty()) matched.notes = ov.notes;
            }
            if (!cname.isEmpty() && !ovUrl.isEmpty()) {
                ApCenterOptionDto opt = centerOptionByLower.get(cname.toLowerCase(Locale.ROOT));
                if (opt != null) opt.currentApUrl = ovUrl;
            }
        }

        // 3. Finalize derived fields & counts
        ApRegistryResponse resp = new ApRegistryResponse();
        Set<String> mappedCenterLowers = new HashSet<>();
        for (ApRegistryEntryDto e : byNormUrl.values()) {
            e.resolvedApiBaseUrl = !e.apiBaseUrl.isEmpty()
                    ? MediaHttpSupport.normalizeBaseUrl(e.apiBaseUrl)
                    : defaultApiBaseFromWebUrl(e.webUrl);
            e.shared = e.centers.size() >= 2;
            e.hasCustomAuth = !e.username.isEmpty() || e.hasPassword;
            e.hasRotatedPassword = rotatedApiBases.contains(e.resolvedApiBaseUrl.toLowerCase(Locale.ROOT));
            if (e.shared) resp.sharedApCount++;
            if (!e.enabled) resp.disabledApCount++;
            for (String cn : e.centers) {
                mappedCenterLowers.add(cn.toLowerCase(Locale.ROOT));
                ApCenterOptionDto opt = centerOptionByLower.get(cn.toLowerCase(Locale.ROOT));
                if (opt != null) opt.currentApUrl = e.webUrl;
            }
            resp.entries.add(e);
        }

        resp.entries.sort((a, b) -> {
            if (a.shared != b.shared) return a.shared ? -1 : 1;
            if (a.enabled != b.enabled) return a.enabled ? -1 : 1;
            String ka = !a.centers.isEmpty() ? a.centers.get(0) : a.webUrl;
            String kb = !b.centers.isEmpty() ? b.centers.get(0) : b.webUrl;
            return ka.compareToIgnoreCase(kb);
        });

        resp.allCenters.addAll(centerOptionByLower.values());
        resp.totalApCount = resp.entries.size();
        resp.mappedCenterCount = mappedCenterLowers.size();
        int unmapped = 0;
        for (ApCenterOptionDto opt : resp.allCenters) {
            if (opt.currentApUrl.isEmpty()) unmapped++;
        }
        resp.unmappedCenterCount = unmapped;
        return resp;
    }

    public ApRegistryResponse saveRegistryEntry(ApRegistrySaveRequest req) {
        if (req == null) throw new IllegalArgumentException("저장할 AP 정보가 없습니다.");
        String rawWeb = str(req.webUrl);
        if (rawWeb.isEmpty()) throw new IllegalArgumentException("AP Web URL을 입력하세요.");
        if (!rawWeb.startsWith("http://") && !rawWeb.startsWith("https://")) {
            rawWeb = "https://" + rawWeb;
        }
        String normWeb = normalizeWebUrl(rawWeb);
        if (normWeb.isEmpty()) throw new IllegalArgumentException("올바른 AP Web URL 형식이 아닙니다.");
        String origNorm = normalizeWebUrl(str(req.originalWebUrl));
        String apiBaseOverride = MediaHttpSupport.normalizeBaseUrl(str(req.apiBaseUrl));

        List<String> cleanCenters = new ArrayList<>();
        Set<String> cleanCenterLowers = new LinkedHashSet<>();
        if (req.centers != null) {
            for (String cn : req.centers) {
                String t = str(cn);
                if (!t.isEmpty() && cleanCenterLowers.add(t.toLowerCase(Locale.ROOT))) {
                    cleanCenters.add(t);
                }
            }
        }

        Map<String, String> secrets = secretService.readSecretMap(SECRETS_KEY);
        boolean secretChanged = false;

        List<ApRegistryEntryDto> stored = loadStoredRegistryEntries(secrets);
        ApRegistryEntryDto target = null;
        for (ApRegistryEntryDto e : stored) {
            String ek = normalizeWebUrl(e.webUrl).toLowerCase(Locale.ROOT);
            if ((!origNorm.isEmpty() && ek.equalsIgnoreCase(origNorm)) || ek.equalsIgnoreCase(normWeb)) {
                target = e;
                break;
            }
        }
        boolean isNew = (target == null);

        // Remove assigned centers from any other explicit AP entry so 1 center maps cleanly to 1 AP
        for (ApRegistryEntryDto other : stored) {
            if (other == target) continue;
            other.centers.removeIf(c -> cleanCenterLowers.contains(c.toLowerCase(Locale.ROOT)));
        }

        if (target == null) {
            target = new ApRegistryEntryDto();
            stored.add(target);
        }

        // Handle per-AP encrypted password (including URL rename migration)
        String oldKey = !origNorm.isEmpty() ? registrySecretKey(origNorm) : "";
        String newKey = registrySecretKey(normWeb);
        if (req.clearPassword) {
            if (!oldKey.isEmpty() && secrets.remove(oldKey) != null) secretChanged = true;
            if (secrets.remove(newKey) != null) secretChanged = true;
        } else if (req.password != null && !req.password.isEmpty()) {
            secrets.put(newKey, secretService.encryptSecret(CRYPTO_DOMAIN, req.password));
            if (!oldKey.isEmpty() && !oldKey.equals(newKey)) secrets.remove(oldKey);
            secretChanged = true;
        } else if (!oldKey.isEmpty() && !oldKey.equals(newKey) && notEmpty(secrets.get(oldKey))) {
            secrets.put(newKey, secrets.remove(oldKey));
            secretChanged = true;
        } else if (isNew) {
            // Migrate any legacy override password for assigned centers if present
            for (String cn : cleanCenters) {
                String legKey = overrideSecretKey(cn, "");
                if (notEmpty(secrets.get(legKey)) && !notEmpty(secrets.get(newKey))) {
                    secrets.put(newKey, secrets.get(legKey));
                    secretChanged = true;
                    break;
                }
            }
        }

        target.webUrl = normWeb;
        target.displayUrl = rawWeb;
        target.apiBaseUrl = apiBaseOverride;
        target.label = str(req.label);
        target.enabled = req.enabled;
        target.username = str(req.username);
        target.notes = str(req.notes);
        target.centers = cleanCenters;
        target.explicitEntry = true;

        // Deduplicate entries if rename collided with an existing normWeb
        Map<String, ApRegistryEntryDto> dedup = new LinkedHashMap<>();
        for (ApRegistryEntryDto e : stored) {
            String k = normalizeWebUrl(e.webUrl).toLowerCase(Locale.ROOT);
            if (!k.isEmpty()) dedup.put(k, e);
        }
        saveStoredRegistryEntries(new ArrayList<>(dedup.values()));
        if (secretChanged) {
            secretService.writeSecretMap(SECRETS_KEY, secrets);
        }

        // Prune redundant legacy ap.config overrides for these centers / URL so registry entry governs cleanly
        pruneLegacyOverridesFor(cleanCenterLowers, origNorm, normWeb);

        // Sync dialplan_centers.ap_url when enabled
        int dpChanged = 0;
        if (req.syncDialPlan) {
            dpChanged = dialPlanService.syncApUrlForCenters(
                    origNorm, normWeb, rawWeb, cleanCenters, auditService.currentUsername());
        }

        // Evict bundle cache so any API Base URL / URL update applies immediately
        if (!origNorm.isEmpty()) bundleCache.remove(origNorm);
        bundleCache.remove(normWeb);

        auditService.recordSimple(
                isNew ? "CREATE" : "UPDATE",
                "AP",
                "Registry",
                normWeb,
                "",
                String.join(", ", cleanCenters),
                String.format(Locale.ROOT, "AP %s (센터 %d개, 활성=%s, 선번장 동기화 %d행)",
                        isNew ? "등록" : "수정", cleanCenters.size(), req.enabled ? "Y" : "N", dpChanged));
        return getRegistry();
    }

    public ApRegistryResponse deleteRegistryEntry(ApRegistryDeleteRequest req) {
        if (req == null || str(req.webUrl).isEmpty()) {
            throw new IllegalArgumentException("삭제할 AP URL을 지정하세요.");
        }
        String normWeb = normalizeWebUrl(req.webUrl);
        Map<String, String> secrets = secretService.readSecretMap(SECRETS_KEY);
        List<ApRegistryEntryDto> stored = loadStoredRegistryEntries(secrets);

        Set<String> affectedCenters = new HashSet<>();
        stored.removeIf(e -> {
            if (normalizeWebUrl(e.webUrl).equalsIgnoreCase(normWeb)) {
                for (String c : e.centers) affectedCenters.add(c.toLowerCase(Locale.ROOT));
                return true;
            }
            return false;
        });
        saveStoredRegistryEntries(stored);

        if (secrets.remove(registrySecretKey(normWeb)) != null) {
            secretService.writeSecretMap(SECRETS_KEY, secrets);
        }
        pruneLegacyOverridesFor(affectedCenters, normWeb, normWeb);

        int dpCleared = 0;
        if (req.clearDialPlanUrls) {
            dpCleared = dialPlanService.clearApUrlMatching(normWeb, auditService.currentUsername());
        }
        bundleCache.remove(normWeb);

        auditService.recordSimple(
                "DELETE",
                "AP",
                "Registry",
                normWeb,
                "",
                String.valueOf(dpCleared),
                "AP 등록 삭제 (선번장 ap_url 해제 " + dpCleared + "행)");
        return getRegistry();
    }

    private void pruneLegacyOverridesFor(Set<String> centerLowers, String oldNormUrl, String newNormUrl) {
        Map<String, Object> cfgMap = secretService.readSettingMap(SETTINGS_KEY);
        Object ovRaw = cfgMap.get("overrides");
        if (!(ovRaw instanceof List)) return;
        List<Object> kept = new ArrayList<>();
        boolean changed = false;
        for (Object item : (List<?>) ovRaw) {
            if (!(item instanceof Map)) {
                kept.add(item);
                continue;
            }
            Map<?, ?> m = (Map<?, ?>) item;
            String cn = str(m.get("customerName")).toLowerCase(Locale.ROOT);
            String u = normalizeWebUrl(str(m.get("overrideApUrl")));
            boolean hit = (!cn.isEmpty() && centerLowers.contains(cn))
                    || (!u.isEmpty() && (u.equalsIgnoreCase(oldNormUrl) || u.equalsIgnoreCase(newNormUrl)));
            if (hit) {
                changed = true;
            } else {
                kept.add(item);
            }
        }
        if (changed) {
            cfgMap.put("overrides", kept);
            secretService.writeSettingMap(SETTINGS_KEY, cfgMap, auditService.currentUsername());
        }
    }

    // ==================== Connection Test & Metadata ====================

    public ApTestResponse testConnection(ApTestRequest req) {
        long startNs = System.nanoTime();
        ApTestResponse resp = new ApTestResponse();
        ApRuntimeConfig cfg = loadConfig();
        ResolvedTarget resolved = resolveTarget(
                cfg,
                req != null ? req.customerName : "",
                req != null ? req.webUrl : "",
                req != null ? req.apiBaseUrl : "");
        String webUrl = resolved.webUrl;
        resp.webUrl = webUrl;

        String username = (req != null && !str(req.username).isEmpty())
                ? req.username.trim()
                : resolved.username;
        resp.username = username;

        if (webUrl.isEmpty()) {
            resp.ok = false;
            resp.error = "테스트할 AP Web URL을 입력하거나 AP가 매핑된 센터를 선택하세요.";
            resp.elapsedSeconds = round2((System.nanoTime() - startNs) / 1_000_000_000.0);
            return resp;
        }

        String primaryPw = (req != null && req.password != null && !req.password.isEmpty())
                ? req.password
                : resolved.primaryPassword;
        String secondaryPw = (req != null && req.secondaryPassword != null && !req.secondaryPassword.isEmpty())
                ? req.secondaryPassword
                : cfg.secondaryPassword;
        boolean autoRot = (req != null && req.autoRotatePassword != null) ? req.autoRotatePassword : cfg.autoRotatePassword;
        boolean trust = (req != null && req.trustSelfSigned != null) ? req.trustSelfSigned : cfg.trustSelfSigned;

        if (username.isEmpty() || primaryPw.isEmpty()) {
            resp.ok = false;
            resp.error = "AP 계정 ID와 비밀번호를 입력하거나 저장된 기본 계정을 설정하세요.";
            resp.elapsedSeconds = round2((System.nanoTime() - startNs) / 1_000_000_000.0);
            return resp;
        }

        try {
            AuthResult auth = authenticate(
                    webUrl, resolved.apiBaseUrl, username, primaryPw, secondaryPw, autoRot, trust, true);
            resp.apiBase = auth.apiBase;
            resp.capabilities = auth.capabilities;
            resp.passwordRotated = auth.rotated;
            resp.twoFaEnabled = auth.capabilities.twoFaEnabled;

            SessionClient api = new SessionClient(auth.apiBase, trust);
            Map<String, String> hdr = bearerHeader(auth.token);
            resp.centerCount = parseResultsArray(api.get("/api/center", hdr)).size();
            resp.orgCount = parseResultsArray(api.get("/api/organization", hdr)).size();
            resp.ctiCount = parseResultsArray(api.get("/api/cti", hdr)).size();
            resp.agentCount = parseResultsArray(api.get("/api/agents", hdr)).size();
            resp.ok = true;
            resp.summary = String.format(Locale.ROOT,
                    "인증 성공 (%s%s) · 센터 %d · 팀 %d · CTI %d · 상담원 %d명%s",
                    auth.username,
                    auth.rotated ? " · 만료 비번 자동 회전" : "",
                    resp.centerCount, resp.orgCount, resp.ctiCount, resp.agentCount,
                    resp.twoFaEnabled ? " [주의: 2FA(OTP) 활성 AP]" : "");
            auditService.recordSimple("CONNECT", "AP", "ConnectionTest", webUrl, "", "", resp.summary);
        } catch (Exception ex) {
            resp.ok = false;
            resp.error = ex.getMessage();
            auditService.recordSimple("ERROR", "AP", "ConnectionTest", webUrl, "", "", ex.getMessage());
        }
        resp.elapsedSeconds = round2((System.nanoTime() - startNs) / 1_000_000_000.0);
        return resp;
    }

    public ApContextResponse loadContext(String customerName, String overrideApUrl) {
        long startNs = System.nanoTime();
        ApContextResponse resp = new ApContextResponse();
        resp.customerName = str(customerName);

        ApRuntimeConfig cfg = loadConfig();
        resp.enabled = cfg.enabled;
        resp.configured = cfg.configured;

        if (!cfg.enabled) {
            resp.supported = false;
            resp.skipReason = "관리자 설정에서 AP 연동이 비활성화되어 있습니다.";
            resp.elapsedSeconds = round2((System.nanoTime() - startNs) / 1_000_000_000.0);
            return resp;
        }

        ResolvedTarget resolved = resolveTarget(cfg, resp.customerName, overrideApUrl, "");
        resp.webUrl = resolved.webUrl;
        if (!resolved.enabled) {
            resp.supported = false;
            resp.skipReason = !resolved.skipReason.isEmpty() ? resolved.skipReason : "AP 연동 제외 대상입니다.";
            resp.elapsedSeconds = round2((System.nanoTime() - startNs) / 1_000_000_000.0);
            return resp;
        }
        String webUrl = resolved.webUrl;

        if (webUrl.isEmpty()) {
            resp.supported = false;
            resp.skipReason = "등록된 AP URL이 없습니다.";
            resp.elapsedSeconds = round2((System.nanoTime() - startNs) / 1_000_000_000.0);
            return resp;
        }

        String user = resolved.username;
        String pw = resolved.primaryPassword;
        if (user.isEmpty() || pw.isEmpty()) {
            resp.supported = false;
            resp.skipReason = "포탈 관리 > 업무 AP 관리에서 공통 계정이 설정되지 않았습니다.";
            resp.elapsedSeconds = round2((System.nanoTime() - startNs) / 1_000_000_000.0);
            return resp;
        }

        try {
            AuthResult auth = authenticate(
                    webUrl, resolved.apiBaseUrl, user, pw, cfg.secondaryPassword, cfg.autoRotatePassword, cfg.trustSelfSigned, false);
            resp.apiBase = auth.apiBase;
            resp.authUsername = auth.username;
            resp.passwordRotated = auth.rotated;
            resp.capabilities = auth.capabilities;
            resp.twoFaEnabled = auth.capabilities.twoFaEnabled;

            if (auth.capabilities.twoFaEnabled) {
                resp.supported = false;
                resp.skipReason = "구글 OTP(2FA)가 활성화된 AP이므로 자동 생성 대상에서 제외됩니다.";
                resp.elapsedSeconds = round2((System.nanoTime() - startNs) / 1_000_000_000.0);
                return resp;
            }
            if (!auth.capabilities.hasCtiPersonCheck && auth.capabilities.requiresIsActive) {
                resp.supported = false;
                resp.skipReason = "외부 콜시스템 분리형 AP(CTI Person 조회 미지원)로 제외됩니다.";
                resp.elapsedSeconds = round2((System.nanoTime() - startNs) / 1_000_000_000.0);
                return resp;
            }

            SessionClient api = new SessionClient(auth.apiBase, cfg.trustSelfSigned);
            Map<String, String> hdr = bearerHeader(auth.token);

            for (JsonNode n : parseResultsArray(api.get("/api/center", hdr))) {
                String useYn = strOr(text(n, "useYn"), "Y");
                if ("Y".equalsIgnoreCase(useYn)) {
                    resp.centers.add(new ApOptionDto(text(n, "centerId"), text(n, "centerNm"), "", useYn));
                }
            }
            for (JsonNode n : parseResultsArray(api.get("/api/organization", hdr))) {
                String useYn = strOr(text(n, "useYn"), "Y");
                if ("Y".equalsIgnoreCase(useYn)) {
                    resp.orgs.add(new ApOptionDto(text(n, "orgId"), text(n, "orgNm"),
                            text(n, "centerId") + "|" + text(n, "pg"), useYn));
                }
            }
            for (JsonNode n : parseResultsArray(api.get("/api/agent-role", hdr))) {
                String useYn = strOr(text(n, "useYn"), "Y");
                if ("Y".equalsIgnoreCase(useYn)) {
                    resp.roles.add(new ApOptionDto(text(n, "roleId"), text(n, "roleNm"), text(n, "role"), useYn));
                }
            }
            if (auth.capabilities.supportsWallboard) {
                for (JsonNode n : parseResultsArray(api.get("/api/wallboard", hdr))) {
                    String useYn = strOr(text(n, "useYn"), "Y");
                    if ("Y".equalsIgnoreCase(useYn)) {
                        String pkgId = text(n, "pkgId");
                        String label = !text(n, "section").isEmpty() ? (pkgId + " · " + text(n, "section")) : pkgId;
                        resp.wallboards.add(new ApOptionDto(pkgId, label, "", useYn));
                    }
                }
                // Dedupe wallboards by pkgId keeping first label
                resp.wallboards = dedupeOptionsById(resp.wallboards);
            }

            if (auth.capabilities.supportsCallNumber || auth.capabilities.supportsTenantList) {
                Map<String, Object> ccBody = new LinkedHashMap<>();
                Map<String, Object> inner = new LinkedHashMap<>();
                inner.put("useYn", "Y");
                ccBody.put("body", inner);
                for (JsonNode n : parseResultsArray(api.postJson("/api/common/code", ccBody, hdr))) {
                    String cat = text(n, "categoryId").toLowerCase(Locale.ROOT);
                    if ("callnumber".equals(cat) && auth.capabilities.supportsCallNumber) {
                        resp.callNumbers.add(new ApOptionDto(text(n, "commonCd"), text(n, "commonNm"), text(n, "customCd"), "Y"));
                    } else if ("tenant".equals(cat) && auth.capabilities.supportsTenantList) {
                        resp.tenants.add(new ApOptionDto(text(n, "commonCd"), text(n, "commonNm"), "", "Y"));
                    }
                }
                resp.callNumbers = dedupeOptionsById(resp.callNumbers);
                resp.tenants = dedupeOptionsById(resp.tenants);
            }

            if (auth.capabilities.supportsBrandList) {
                for (JsonNode n : parseResultsArray(api.get("/api/brand", hdr))) {
                    String useYn = strOr(text(n, "useYn"), "Y");
                    if ("Y".equalsIgnoreCase(useYn)) {
                        resp.brands.add(new ApOptionDto(text(n, "brandCd"), text(n, "brandNm"), text(n, "tenantCd"), useYn));
                    }
                }
            }

            for (JsonNode n : parseResultsArray(api.get("/api/cti", hdr))) {
                ApCtiDto c = new ApCtiDto();
                c.id = text(n, "_id");
                c.centerId = text(n, "centerId");
                c.ctiId = text(n, "ctiId");
                if (!c.ctiId.isEmpty()) resp.existingCtis.add(c);
            }

            for (JsonNode n : parseResultsArray(api.get("/api/agents", hdr))) {
                resp.existingAgents.add(toApAgentDto(n));
            }

            resp.supported = true;
            resp.ok = true;
        } catch (Exception ex) {
            resp.ok = false;
            resp.supported = false;
            resp.error = ex.getMessage();
            resp.skipReason = ex.getMessage();
        }
        resp.elapsedSeconds = round2((System.nanoTime() - startNs) / 1_000_000_000.0);
        return resp;
    }

    // ==================== Batch Create (CTI First -> Agents) ====================

    public ApBatchCreateResponse batchCreateAgents(ApBatchCreateRequest req) {
        long startNs = System.nanoTime();
        ApBatchCreateResponse resp = new ApBatchCreateResponse();
        if (req == null || req.items == null || req.items.isEmpty()) {
            throw new IllegalArgumentException("생성할 AP 계정이 없습니다.");
        }
        resp.customerName = str(req.customerName);
        ApRuntimeConfig cfg = loadConfig();
        ResolvedTarget resolved = requireEnabledTarget(cfg, resp.customerName, req.overrideApUrl);

        AuthResult auth = authenticate(
                resolved.webUrl, resolved.apiBaseUrl, resolved.username, resolved.primaryPassword,
                cfg.secondaryPassword, cfg.autoRotatePassword, cfg.trustSelfSigned, false);
        resp.apiBase = auth.apiBase;
        SessionClient api = new SessionClient(auth.apiBase, cfg.trustSelfSigned);
        Map<String, String> hdr = bearerHeader(auth.token);

        // Load current CTIs & Agents
        Set<String> existingCtiKeys = new HashSet<>();
        for (JsonNode n : parseResultsArray(api.get("/api/cti", hdr))) {
            existingCtiKeys.add(text(n, "centerId") + "|" + text(n, "ctiId"));
        }
        Set<String> existingAgentIds = new HashSet<>();
        for (JsonNode n : parseResultsArray(api.get("/api/agents", hdr))) {
            existingAgentIds.add(text(n, "agentId"));
        }

        // Step A: Register missing CTI IDs in Center Management -> CTI Management first!
        Set<String> failedCtiKeys = new HashSet<>();
        if (req.registerMissingCti) {
            Set<String> neededCtiKeys = new LinkedHashSet<>();
            for (ApAgentCreateItem item : req.items) {
                if (item == null) continue;
                String cid = strOr(item.centerId, "C0001");
                String cti = str(item.agentCtiId);
                boolean hasPhoneSkill = item.agentSkill != null && item.agentSkill.contains("p");
                if (hasPhoneSkill && !cti.isEmpty()) {
                    neededCtiKeys.add(cid + "|" + cti);
                }
            }
            for (String key : neededCtiKeys) {
                int bar = key.indexOf('|');
                String cid = key.substring(0, bar);
                String cti = key.substring(bar + 1);
                if (existingCtiKeys.contains(key)) {
                    resp.ctiSkippedCount++;
                    continue;
                }
                try {
                    Map<String, Object> bodyWrap = new LinkedHashMap<>();
                    Map<String, Object> inner = new LinkedHashMap<>();
                    inner.put("centerId", cid);
                    inner.put("ctiId", cti);
                    bodyWrap.put("body", inner);
                    HttpResult cr = api.postJson("/api/cti/create", bodyWrap, hdr);
                    if (isApSuccess(cr)) {
                        resp.ctiCreatedCount++;
                        existingCtiKeys.add(key);
                        resp.logs.add("[CTI 등록] " + cid + " / " + cti + " -> 완료");
                    } else {
                        resp.ctiFailedCount++;
                        failedCtiKeys.add(key);
                        resp.logs.add("[CTI 등록 실패] " + cid + " / " + cti + " -> " + extractApMessage(cr));
                    }
                } catch (Exception ex) {
                    resp.ctiFailedCount++;
                    failedCtiKeys.add(key);
                    resp.logs.add("[CTI 등록 오류] " + cid + " / " + cti + " -> " + ex.getMessage());
                }
            }
        }

        // Step B: Register Agents (/api/agents/create)
        for (ApAgentCreateItem item : req.items) {
            if (item == null) continue;
            ApBatchResultItem ri = new ApBatchResultItem();
            ri.agentId = str(item.agentId);
            ri.agentNm = strOr(item.agentNm, ri.agentId);
            ri.agentCtiId = str(item.agentCtiId);
            String cid = strOr(item.centerId, "C0001");

            if (ri.agentId.isEmpty()) {
                ri.ok = false;
                ri.message = "사용자 ID 누락";
                resp.failedCount++;
                resp.results.add(ri);
                continue;
            }
            if (existingAgentIds.contains(ri.agentId)) {
                ri.ok = true;
                ri.skipped = true;
                ri.message = "이미 존재하는 사용자 ID (건너뜀)";
                resp.skippedCount++;
                resp.results.add(ri);
                resp.logs.add("[AP 건너뜀] " + ri.agentId + " (이미 존재)");
                continue;
            }
            if (!ri.agentCtiId.isEmpty() && failedCtiKeys.contains(cid + "|" + ri.agentCtiId)) {
                ri.ok = false;
                ri.message = "선행 CTI 등록 실패로 계정 생성 중단 (" + ri.agentCtiId + ")";
                resp.failedCount++;
                resp.results.add(ri);
                resp.logs.add("[AP 실패] " + ri.agentId + " -> " + ri.message);
                continue;
            }

            try {
                Map<String, Object> payload = buildCreatePayload(item, auth.capabilities, auth.username);
                HttpResult ar = api.postJson("/api/agents/create", payload, hdr);
                if (isApSuccess(ar)) {
                    ri.ok = true;
                    ri.message = "생성 완료";
                    resp.createdCount++;
                    existingAgentIds.add(ri.agentId);
                    resp.logs.add("[AP 생성] " + ri.agentId + " (" + ri.agentNm + ", 내선 " + strOr(item.agentDN, "-") + ", CTI " + strOr(item.agentCtiId, "-") + ")");
                } else {
                    ri.ok = false;
                    ri.message = extractApMessage(ar);
                    resp.failedCount++;
                    resp.logs.add("[AP 생성 실패] " + ri.agentId + " -> " + ri.message);
                }
            } catch (Exception ex) {
                ri.ok = false;
                ri.message = ex.getMessage();
                resp.failedCount++;
                resp.logs.add("[AP 생성 오류] " + ri.agentId + " -> " + ex.getMessage());
            }
            resp.results.add(ri);
        }

        resp.ok = resp.failedCount == 0 && resp.ctiFailedCount == 0;
        resp.elapsedSeconds = round2((System.nanoTime() - startNs) / 1_000_000_000.0);
        auditService.recordSimple(
                resp.ok ? "CREATE" : "ERROR",
                "AP",
                "BatchCreate",
                resp.customerName,
                resp.apiBase,
                String.valueOf(resp.createdCount),
                String.format(Locale.ROOT, "CTI +%d / AP +%d (건너뜀 %d, 실패 %d)",
                        resp.ctiCreatedCount, resp.createdCount, resp.skippedCount, resp.failedCount));
        return resp;
    }

    // ==================== Delete / Update / Reset Password ====================

    public ApBatchDeleteResponse batchDelete(ApBatchDeleteRequest req) {
        long startNs = System.nanoTime();
        ApBatchDeleteResponse resp = new ApBatchDeleteResponse();
        if (req == null) {
            resp.ok = true;
            return resp;
        }
        ApRuntimeConfig cfg = loadConfig();
        ResolvedTarget resolved = requireEnabledTarget(cfg, str(req.customerName), str(req.overrideApUrl));

        AuthResult auth = authenticate(
                resolved.webUrl, resolved.apiBaseUrl, resolved.username, resolved.primaryPassword,
                cfg.secondaryPassword, cfg.autoRotatePassword, cfg.trustSelfSigned, false);
        SessionClient api = new SessionClient(auth.apiBase, cfg.trustSelfSigned);
        Map<String, String> hdr = bearerHeader(auth.token);

        if (req.agentIds != null) {
            for (String aid : req.agentIds) {
                String cleanId = str(aid);
                if (cleanId.isEmpty()) continue;
                try {
                    HttpResult dr = api.delete("/api/agents/" + encodeSegment(cleanId), hdr);
                    if (isApSuccess(dr)) {
                        resp.deletedCount++;
                        resp.logs.add("[AP 계정 삭제] " + cleanId);
                    } else {
                        resp.failedCount++;
                        resp.logs.add("[AP 계정 삭제 실패] " + cleanId + " -> " + extractApMessage(dr));
                    }
                } catch (Exception ex) {
                    resp.failedCount++;
                    resp.logs.add("[AP 계정 삭제 오류] " + cleanId + " -> " + ex.getMessage());
                }
            }
        }

        if (req.ctiTargets != null) {
            for (ApCtiDto c : req.ctiTargets) {
                if (c == null || str(c.ctiId).isEmpty()) continue;
                String cid = strOr(c.centerId, "C0001");
                String cti = str(c.ctiId);
                try {
                    HttpResult dr = api.delete("/api/center/" + encodeSegment(cid) + "/cti/" + encodeSegment(cti), hdr);
                    if (isApSuccess(dr)) {
                        resp.ctiDeletedCount++;
                        resp.logs.add("[AP CTI 삭제] " + cid + " / " + cti);
                    } else {
                        resp.failedCount++;
                        resp.logs.add("[AP CTI 삭제 실패] " + cid + " / " + cti + " -> " + extractApMessage(dr));
                    }
                } catch (Exception ex) {
                    resp.failedCount++;
                    resp.logs.add("[AP CTI 삭제 오류] " + cid + " / " + cti + " -> " + ex.getMessage());
                }
            }
        }

        resp.ok = resp.failedCount == 0;
        resp.elapsedSeconds = round2((System.nanoTime() - startNs) / 1_000_000_000.0);
        auditService.recordSimple(
                resp.ok ? "DELETE" : "ERROR",
                "AP",
                "BatchDelete",
                str(req.customerName),
                auth.apiBase,
                String.valueOf(resp.deletedCount + resp.ctiDeletedCount),
                String.format(Locale.ROOT, "AP 계정 -%d / AP CTI -%d (실패 %d)",
                        resp.deletedCount, resp.ctiDeletedCount, resp.failedCount));
        return resp;
    }

    public ApBatchCreateResponse batchUpdate(ApBatchUpdateRequest req) {
        long startNs = System.nanoTime();
        ApBatchCreateResponse resp = new ApBatchCreateResponse();
        if (req == null || req.items == null || req.items.isEmpty()) {
            throw new IllegalArgumentException("수정할 AP 계정 항목이 없습니다.");
        }
        resp.customerName = str(req.customerName);
        ApRuntimeConfig cfg = loadConfig();
        ResolvedTarget resolved = requireEnabledTarget(cfg, resp.customerName, "");

        AuthResult auth = authenticate(
                resolved.webUrl, resolved.apiBaseUrl, resolved.username, resolved.primaryPassword,
                cfg.secondaryPassword, cfg.autoRotatePassword, cfg.trustSelfSigned, false);
        resp.apiBase = auth.apiBase;
        SessionClient api = new SessionClient(auth.apiBase, cfg.trustSelfSigned);
        Map<String, String> hdr = bearerHeader(auth.token);

        Map<String, JsonNode> rawById = new LinkedHashMap<>();
        for (JsonNode n : parseResultsArray(api.get("/api/agents", hdr))) {
            rawById.put(text(n, "agentId"), n);
        }

        Set<String> existingCtiKeys = new HashSet<>();
        for (JsonNode n : parseResultsArray(api.get("/api/cti", hdr))) {
            existingCtiKeys.add(text(n, "centerId") + "|" + text(n, "ctiId"));
        }

        for (ApAgentUpdateItem item : req.items) {
            if (item == null || str(item.agentId).isEmpty()) continue;
            ApBatchResultItem ri = new ApBatchResultItem();
            ri.agentId = str(item.agentId);
            JsonNode cur = rawById.get(ri.agentId);
            if (cur == null) {
                ri.ok = false;
                ri.message = "AP에 존재하지 않는 사용자 ID";
                resp.failedCount++;
                resp.results.add(ri);
                continue;
            }
            try {
                String cid = item.centerId != null ? strOr(item.centerId, "C0001") : strOr(text(cur, "centerId"), "C0001");
                String cti = item.agentCtiId != null ? str(item.agentCtiId) : text(cur, "agentCtiId");
                if (!Boolean.FALSE.equals(item.registerMissingCti) && !cti.isEmpty() && !existingCtiKeys.contains(cid + "|" + cti)) {
                    Map<String, Object> ctiBody = new LinkedHashMap<>();
                    Map<String, Object> inner = new LinkedHashMap<>();
                    inner.put("centerId", cid);
                    inner.put("ctiId", cti);
                    ctiBody.put("body", inner);
                    HttpResult cr = api.postJson("/api/cti/create", ctiBody, hdr);
                    if (isApSuccess(cr)) {
                        resp.ctiCreatedCount++;
                        existingCtiKeys.add(cid + "|" + cti);
                    }
                }

                Map<String, Object> body = new LinkedHashMap<>();
                body.put("agentId", ri.agentId);
                body.put("agentNm", item.agentNm != null ? item.agentNm : text(cur, "agentNm"));
                body.put("roleId", item.roleId != null ? item.roleId : text(cur, "roleId"));
                body.put("role", item.role != null ? item.role : text(cur, "role"));
                body.put("centerId", cid);
                body.put("orgId", item.orgId != null ? item.orgId : text(cur, "orgId"));
                body.put("agentChatBotId", text(cur, "agentChatBotId"));
                body.put("agentChatBotNm", text(cur, "agentChatBotNm"));
                body.put("agentChatManagerId", text(cur, "agentChatManagerId"));
                body.put("maxChatDistCnt", cur.has("maxChatDistCnt") ? cur.get("maxChatDistCnt").asInt(0) : 0);
                body.put("agentCtiId", cti);
                body.put("agentDN", item.agentDN != null ? item.agentDN : text(cur, "agentDN"));
                body.put("agentPg", item.agentPg != null ? item.agentPg : text(cur, "agentPg"));
                body.put("agentEmpNo", text(cur, "agentEmpNo"));
                body.put("email", text(cur, "email"));
                body.put("uuid", text(cur, "uuid"));
                body.put("photoURL", text(cur, "photoURL"));
                body.put("agentSkill", item.agentSkill != null ? item.agentSkill : textList(cur, "agentSkill"));
                if (item.clientIps != null) {
                    body.put("clientIp", auth.capabilities.clientIpArray
                            ? cleanList(item.clientIps)
                            : joinIps(item.clientIps));
                } else if (cur.has("clientIp")) {
                    body.put("clientIp", auth.capabilities.clientIpArray
                            ? extractClientIpList(cur)
                            : extractClientIpRaw(cur));
                }
                if (auth.capabilities.supportsWallboard) {
                    body.put("miniDashboardViewList", item.miniDashboardViewList != null
                            ? cleanList(item.miniDashboardViewList)
                            : textList(cur, "miniDashboardViewList"));
                }
                if (auth.capabilities.supportsDynamicOut) {
                    body.put("isDynamicOut", item.isDynamicOut != null
                            ? item.isDynamicOut
                            : strOr(text(cur, "isDynamicOut"), "N"));
                }
                if (auth.capabilities.supportsCallNumber) {
                    body.put("callNumber", item.callNumber != null
                            ? cleanList(item.callNumber)
                            : textList(cur, "callNumber"));
                }
                if (auth.capabilities.supportsTenantList) {
                    body.put("tenantCdList", item.tenantCdList != null
                            ? cleanList(item.tenantCdList)
                            : textList(cur, "tenantCdList"));
                }
                if (auth.capabilities.supportsBrandList) {
                    body.put("brandCdList", item.brandCdList != null
                            ? cleanList(item.brandCdList)
                            : textList(cur, "brandCdList"));
                }
                if (auth.capabilities.supportsCreatorId) {
                    body.put("updatorId", auth.username);
                }
                if (auth.capabilities.requiresIsActive || cur.has("isActive")) {
                    body.put("isActive", !cur.has("isActive") || cur.get("isActive").asBoolean(true));
                }

                Map<String, Object> wrap = new LinkedHashMap<>();
                wrap.put("body", body);
                HttpResult pr = api.patchJson("/api/agents/" + encodeSegment(ri.agentId), wrap, hdr);
                if (isApSuccess(pr)) {
                    ri.ok = true;
                    ri.message = "수정 완료";
                    resp.createdCount++;
                    resp.logs.add("[AP 수정] " + ri.agentId);
                } else {
                    ri.ok = false;
                    ri.message = extractApMessage(pr);
                    resp.failedCount++;
                    resp.logs.add("[AP 수정 실패] " + ri.agentId + " -> " + ri.message);
                }
            } catch (Exception ex) {
                ri.ok = false;
                ri.message = ex.getMessage();
                resp.failedCount++;
            }
            resp.results.add(ri);
        }

        resp.ok = resp.failedCount == 0;
        resp.elapsedSeconds = round2((System.nanoTime() - startNs) / 1_000_000_000.0);
        auditService.recordSimple(resp.ok ? "UPDATE" : "ERROR", "AP", "BatchUpdate", resp.customerName, auth.apiBase,
                String.valueOf(resp.createdCount), String.format(Locale.ROOT, "AP 수정 %d건 (실패 %d)", resp.createdCount, resp.failedCount));
        return resp;
    }

    public ApBatchResultItem resetAgentPassword(ApResetPasswordRequest req) {
        if (req == null || str(req.agentId).isEmpty()) {
            throw new IllegalArgumentException("비밀번호를 초기화할 사용자 ID가 필요합니다.");
        }
        ApRuntimeConfig cfg = loadConfig();
        ResolvedTarget resolved = requireEnabledTarget(cfg, str(req.customerName), "");

        AuthResult auth = authenticate(
                resolved.webUrl, resolved.apiBaseUrl, resolved.username, resolved.primaryPassword,
                cfg.secondaryPassword, cfg.autoRotatePassword, cfg.trustSelfSigned, false);
        SessionClient api = new SessionClient(auth.apiBase, cfg.trustSelfSigned);
        HttpResult pr = api.patchJson("/api/agents/" + encodeSegment(str(req.agentId)) + "/reset-password",
                new LinkedHashMap<>(), bearerHeader(auth.token));
        ApBatchResultItem res = new ApBatchResultItem();
        res.agentId = str(req.agentId);
        res.ok = isApSuccess(pr);
        if (res.ok) {
            JsonNode root = safeJson(pr.body);
            String apMsg = root != null ? text(root, "message") : "";
            String apResultText = root != null && root.path("result").isTextual() ? root.path("result").asText("").trim() : "";
            StringBuilder sb = new StringBuilder("비밀번호 초기화 완료");
            if (!apResultText.isEmpty()) sb.append(" (").append(apResultText).append(")");
            else if (!apMsg.isEmpty()) sb.append(" · ").append(apMsg);
            res.message = sb.toString();
        } else {
            res.message = extractApMessage(pr);
        }
        auditService.recordSimple(res.ok ? "UPDATE" : "ERROR", "AP", "ResetPassword", str(req.customerName), res.agentId, "", res.message);
        return res;
    }

    // ==================== Payload Builder & Auth Internals ====================

    private Map<String, Object> buildCreatePayload(ApAgentCreateItem item, ApCapabilitiesDto cap, String authUsername) {
        Map<String, Object> p = new LinkedHashMap<>();
        p.put("agentId", str(item.agentId));
        p.put("agentNm", strOr(item.agentNm, str(item.agentId)));
        String roleId = strOr(item.roleId, "R0003");
        p.put("roleId", roleId);
        p.put("role", strOr(item.role, "agent"));
        p.put("centerId", strOr(item.centerId, "C0001"));
        p.put("orgId", str(item.orgId));
        p.put("agentChatBotId", "");
        p.put("agentChatBotNm", "");
        p.put("agentChatManagerId", "");
        p.put("maxChatDistCnt", 0);
        p.put("agentCtiId", str(item.agentCtiId));
        p.put("agentDN", str(item.agentDN));
        p.put("agentPg", str(item.agentPg));
        p.put("agentEmpNo", str(item.agentEmpNo));
        if (cap.clientIpArray) {
            p.put("clientIp", cleanList(item.clientIps));
        } else {
            p.put("clientIp", joinIps(item.clientIps));
        }
        p.put("email", str(item.email));
        p.put("uuid", UUID.randomUUID().toString());
        p.put("photoURL", photoForRole(roleId));
        p.put("agentSkill", item.agentSkill != null ? cleanList(item.agentSkill) : Arrays.asList("p"));

        if (cap.supportsWallboard) {
            p.put("miniDashboardViewList", cleanList(item.miniDashboardViewList));
        }
        if (cap.supportsDynamicOut) {
            p.put("isDynamicOut", "Y".equalsIgnoreCase(str(item.isDynamicOut)) ? "Y" : "N");
        }
        if (cap.supportsCallNumber) {
            p.put("callNumber", cleanList(item.callNumber));
        }
        if (cap.supportsTenantList) {
            p.put("tenantCdList", cleanList(item.tenantCdList));
        }
        if (cap.supportsBrandList) {
            p.put("brandCdList", cleanList(item.brandCdList));
        }
        if (cap.supportsCreatorId && !str(authUsername).isEmpty()) {
            p.put("creatorId", authUsername);
            p.put("updatorId", authUsername);
        }

        Map<String, Object> layoutCfg = new LinkedHashMap<>();
        layoutCfg.put("mode", "boxed");
        layoutCfg.put("scroll", "content");
        layoutCfg.put("navbar", Collections.singletonMap("display", true));
        Map<String, Object> toolbar = new LinkedHashMap<>();
        toolbar.put("display", true);
        toolbar.put("position", "below");
        layoutCfg.put("toolbar", toolbar);
        Map<String, Object> footer = new LinkedHashMap<>();
        footer.put("display", true);
        footer.put("style", "fixed");
        layoutCfg.put("footer", footer);

        Map<String, Object> layout = new LinkedHashMap<>();
        layout.put("style", "layout2");
        layout.put("config", layoutCfg);

        Map<String, Object> theme = new LinkedHashMap<>();
        theme.put("main", "greeny");
        theme.put("navbar", "mainThemeDark");
        theme.put("toolbar", "mainThemeDark");
        theme.put("footer", "mainThemeDark");

        Map<String, Object> settings = new LinkedHashMap<>();
        settings.put("layout", layout);
        settings.put("customScrollbars", true);
        settings.put("theme", theme);

        Map<String, Object> uiSetting = new LinkedHashMap<>();
        uiSetting.put("settings", settings);
        uiSetting.put("shortcuts", Arrays.asList("calendar", "mail", "contacts", "todo"));
        p.put("uiSetting", uiSetting);
        return p;
    }

    private AuthResult authenticate(
            String webUrl,
            String explicitApiBaseUrl,
            String username,
            String primaryPw,
            String secondaryPw,
            boolean autoRotate,
            boolean trustSelfSigned,
            boolean forceRefreshBundle) {

        CachedBundleMeta meta = resolveBundleMetadata(webUrl, trustSelfSigned, forceRefreshBundle);
        String apiBase = !str(explicitApiBaseUrl).isEmpty()
                ? MediaHttpSupport.normalizeBaseUrl(explicitApiBaseUrl)
                : meta.apiBase;
        ApCapabilitiesDto cap = copyCapabilities(meta.capabilities);
        SessionClient api = new SessionClient(apiBase, trustSelfSigned);

        // Check 2FA status safely (doesn't lock account)
        try {
            HttpResult r2fa = api.get("/api/auth/2fa/status/" + encodeSegment(username));
            if (r2fa.statusCode >= 200 && r2fa.statusCode < 300) {
                JsonNode n2fa = r2fa.asJson();
                boolean enabled = n2fa.path("result").path("isEnabled").asBoolean(false)
                        || n2fa.path("result").path("info").path("isEnabled").asBoolean(false);
                cap.twoFaEnabled = enabled;
            }
        } catch (Exception ignored) {
        }

        // Check password state BEFORE login attempt to avoid lockouts!
        int failCnt = 0;
        String pwdStateCd = "";
        try {
            HttpResult rps = api.get("/api/password-state/" + encodeSegment(username));
            if (rps.statusCode >= 200 && rps.statusCode < 300) {
                JsonNode arr = rps.asJson().path("result").path("results");
                if (arr.isArray() && arr.size() > 0) {
                    pwdStateCd = text(arr.get(0), "pwdStateCd");
                    failCnt = arr.get(0).path("pwdNotMatchCnt").asInt(0);
                }
            }
        } catch (Exception ignored) {
        }

        if ("02".equals(pwdStateCd)) {
            throw new IllegalStateException("AP 계정 '" + username + "'이 잠금 상태(pwdStateCd=02)입니다.");
        }
        if ("06".equals(pwdStateCd)) {
            throw new IllegalStateException("AP 계정 '" + username + "'이 비활성 상태(pwdStateCd=06)입니다.");
        }

        Map<String, String> secrets = secretService.readSecretMap(SECRETS_KEY);
        String activeKey = "activeByUrl::" + apiBase + "::" + username;
        String cachedActivePw = secretService.decryptSecret(CRYPTO_DOMAIN, secrets.get(activeKey));

        String pw1 = primaryPw != null ? primaryPw : "";
        String pw2 = (secondaryPw != null && !secondaryPw.isEmpty()) ? secondaryPw : swapBang(pw1);

        // If AP already reports a password-change/reset state (00/03/04/05/07),
        // immediately try (1번 -> 2번) password change & login verify, then reverse (2번 -> 1번) on failure.
        if (isPasswordChangeRequiredState(pwdStateCd)) {
            if (!autoRotate) {
                throw new IllegalStateException("AP 비밀번호 재설정/변경이 필요합니다(pwdStateCd=" + pwdStateCd + "). 설정에서 자동 로테이션을 켜거나 비밀번호를 변경하세요.");
            }
            return rotatePasswordAndLogin(api, webUrl, apiBase, username, pw1, pw2, false, failCnt, activeKey, pwdStateCd, cap);
        }

        List<String> candidates = new ArrayList<>();
        if (!cachedActivePw.isEmpty()) candidates.add(cachedActivePw);
        if (!pw1.isEmpty() && !candidates.contains(pw1)) candidates.add(pw1);
        if (failCnt <= 1) {
            if (!pw2.isEmpty() && !candidates.contains(pw2)) candidates.add(pw2);
            String swapped = swapBang(pw1);
            if (!swapped.isEmpty() && !candidates.contains(swapped)) candidates.add(swapped);
        }

        String lastErr = "인증 실패";
        for (int i = 0; i < candidates.size(); i++) {
            String pw = candidates.get(i);
            Map<String, String> loginBody = new LinkedHashMap<>();
            loginBody.put("agentId", username);
            loginBody.put("password", pw);

            HttpResult res = api.postJson("/api/auth", loginBody);
            if (res.statusCode == 200 || res.statusCode == 201) {
                JsonNode root = res.asJson();
                String tok = extractToken(root);
                if (!tok.isEmpty()) {
                    if (!pw.equals(cachedActivePw)) {
                        saveActivePassword(activeKey, pw);
                    }
                    return new AuthResult(webUrl, apiBase, username, tok, false, cap);
                }
            }

            JsonNode errRoot = safeJson(res.body);
            String code = errRoot != null ? text(errRoot, "code") : "";
            String stateCd = errRoot != null ? text(errRoot.path("result").path("state"), "pwdStateCd") : "";
            int errFailCnt = errRoot != null ? errRoot.path("result").path("state").path("pwdNotMatchCnt").asInt(failCnt) : failCnt;
            lastErr = "AP 인증 실패 (HTTP " + res.statusCode + (code.isEmpty() ? "" : ", " + code) + ")";

            if ("A000".equals(code) && isPasswordChangeRequiredState(stateCd)) {
                if (!autoRotate) {
                    throw new IllegalStateException("AP 비밀번호 재설정/변경이 필요합니다(pwdStateCd=" + stateCd + "). 설정에서 자동 로테이션을 켜거나 비밀번호를 변경하세요.");
                }
                boolean reverseFirst = !pw2.isEmpty() && pw.equals(pw2) && !pw.equals(pw1);
                return rotatePasswordAndLogin(api, webUrl, apiBase, username, pw1, pw2, reverseFirst, errFailCnt, activeKey, stateCd, cap);
            }

            if ("02".equals(stateCd) || "06".equals(stateCd) || "A001".equals(code) || "A006".equals(code)) {
                throw new IllegalStateException("AP 인증 불가 (" + code + ", pwdStateCd=" + stateCd + ")");
            }
        }
        throw new IllegalStateException(lastErr);
    }

    private static boolean isPasswordChangeRequiredState(String stateCd) {
        return "00".equals(stateCd)
                || "03".equals(stateCd)
                || "04".equals(stateCd)
                || "05".equals(stateCd)
                || "07".equals(stateCd);
    }

    private AuthResult rotatePasswordAndLogin(
            SessionClient api,
            String webUrl,
            String apiBase,
            String username,
            String pw1,
            String pw2,
            boolean reverseFirst,
            int failCnt,
            String activeKey,
            String stateCd,
            ApCapabilitiesDto cap) {
        if (pw1.isEmpty() || pw2.isEmpty() || pw1.equals(pw2)) {
            throw new IllegalStateException("AP 비밀번호 재설정 필요(pwdStateCd=" + stateCd + ") — 설정된 1번/2번 비밀번호가 서로 달라야 자동 변경할 수 있습니다.");
        }
        if (failCnt >= 3) {
            throw new IllegalStateException("AP 비밀번호 오류 누적(" + failCnt + "회)으로 잠금 방지를 위해 자동 변경을 중단했습니다(pwdStateCd=" + stateCd + ").");
        }

        List<String[]> pairs = new ArrayList<>();
        if (reverseFirst) {
            pairs.add(new String[] { pw2, pw1, "2번→1번" });
            if (failCnt <= 2) {
                pairs.add(new String[] { pw1, pw2, "1번→2번" });
            }
        } else {
            pairs.add(new String[] { pw1, pw2, "1번→2번" });
            if (failCnt <= 2) {
                pairs.add(new String[] { pw2, pw1, "2번→1번" });
            }
        }

        List<String> attemptErrors = new ArrayList<>();
        for (String[] pair : pairs) {
            String oldPw = pair[0];
            String newPw = pair[1];
            String dirLabel = pair[2];

            Map<String, String> rotBody = new LinkedHashMap<>();
            rotBody.put("agentId", username);
            rotBody.put("oldPassword", oldPw);
            rotBody.put("newPassword", newPw);

            HttpResult rNew = api.postJson("/api/auth/new", rotBody);
            JsonNode newRoot = safeJson(rNew.body);
            String rCode = newRoot != null ? text(newRoot, "code") : "";
            String rStateCd = newRoot != null ? text(newRoot.path("result").path("state"), "pwdStateCd") : "";

            if ((rNew.statusCode == 200 || rNew.statusCode == 201) && !rCode.startsWith("A") && !rCode.startsWith("E")) {
                String tok = extractToken(newRoot);
                if (tok.isEmpty()) {
                    // Password changed cleanly without returning a token directly -> verify login with newPw
                    Map<String, String> verifyBody = new LinkedHashMap<>();
                    verifyBody.put("agentId", username);
                    verifyBody.put("password", newPw);
                    HttpResult rLogin = api.postJson("/api/auth", verifyBody);
                    if (rLogin.statusCode == 200 || rLogin.statusCode == 201) {
                        tok = extractToken(rLogin.asJson());
                    }
                }
                if (!tok.isEmpty()) {
                    saveActivePassword(activeKey, newPw);
                    auditService.recordSimple("UPDATE", "AP", "RotatePassword", apiBase, username, "",
                            "AP 비밀번호 재설정 자동 변경 및 로그인 완료 (pwdStateCd=" + stateCd + ", " + dirLabel + ")");
                    return new AuthResult(webUrl, apiBase, username, tok, true, cap);
                }
                attemptErrors.add(dirLabel + ": 변경 후 로그인 토큰 확인 실패");
                continue;
            }

            if ("02".equals(rStateCd) || "06".equals(rStateCd) || "A006".equals(rCode)) {
                throw new IllegalStateException("AP 비밀번호 재설정 불가 (" + rCode + ", pwdStateCd=" + rStateCd + ")");
            }
            attemptErrors.add(dirLabel + ": HTTP " + rNew.statusCode + (rCode.isEmpty() ? "" : " " + rCode));
        }

        throw new IllegalStateException("AP 비밀번호 자동 재설정 실패(pwdStateCd=" + stateCd + "): " + String.join(" / ", attemptErrors));
    }

    private CachedBundleMeta resolveBundleMetadata(String webUrl, boolean trustSelfSigned, boolean forceRefresh) {
        if (!forceRefresh) {
            CachedBundleMeta cached = bundleCache.get(webUrl);
            if (cached != null && (System.currentTimeMillis() - cached.fetchedAtMs) < BUNDLE_CACHE_TTL_MS) {
                return cached;
            }
        }

        String apiBase = defaultApiBaseFromWebUrl(webUrl);
        ApCapabilitiesDto cap = new ApCapabilitiesDto();

        try {
            SessionClient web = new SessionClient(webUrl, trustSelfSigned, 8_000, 15_000);
            HttpResult idxRes = web.get("/");
            if (idxRes.statusCode >= 200 && idxRes.statusCode < 300) {
                Matcher cm = RX_MAIN_CHUNK.matcher(idxRes.body);
                if (cm.find()) {
                    HttpResult jsRes = web.get("/static/js/" + cm.group(1));
                    if (jsRes.statusCode >= 200 && jsRes.statusCode < 300) {
                        String js = jsRes.body;
                        String jsDecoded = decodeUnicodeEscapes(js);

                        // Only check bundle baseURL override for split-port HTTP (:12xxx) deployments
                        if (webUrl.startsWith("http://") && webUrl.contains(":12")) {
                            Matcher bm = RX_BASE_URL.matcher(js);
                            while (bm.find()) {
                                String candidate = str(bm.group(1) != null ? bm.group(1) : bm.group(2));
                                if (!candidate.isEmpty() && !candidate.contains("localhost") && !candidate.contains("127.0.0.1")) {
                                    apiBase = MediaHttpSupport.normalizeBaseUrl(candidate);
                                    break;
                                }
                            }
                        }

                        Matcher ipm = RX_CLIENT_IP_INIT.matcher(js);
                        if (ipm.find()) {
                            cap.clientIpArray = "[]".equals(ipm.group(1));
                        } else {
                            cap.clientIpArray = false;
                        }

                        int anchorIdx = jsDecoded.indexOf("사용자 정보를 저장 하시겠습니까?");
                        String valWin = anchorIdx > 0
                                ? jsDecoded.substring(Math.max(0, anchorIdx - 2200), anchorIdx)
                                : jsDecoded;
                        cap.clientIpRequired = valWin.contains("상담석 IP를 입력하세요");
                        cap.dnRequired = valWin.contains("내선번호를 입력하세요");
                        cap.dnDuplicateCheckUi = valWin.contains("내선번호를 체크하세요")
                                || valWin.contains("사용중인 내선번호")
                                || (anchorIdx < 0 && jsDecoded.contains("사용중인 내선번호"));
                        cap.hasCtiPersonCheck = js.contains("/api/cti-config/person-by-employeeId");

                        Matcher pm = RX_PAYLOAD_BLOCK.matcher(js);
                        if (pm.find()) {
                            String pwin = pm.group();
                            cap.supportsWallboard = pwin.contains("miniDashboardViewList:");
                            cap.supportsDynamicOut = pwin.contains("isDynamicOut:");
                            cap.supportsCallNumber = pwin.contains("callNumber:");
                            cap.supportsTenantList = pwin.contains("tenantCdList:");
                            cap.supportsBrandList = pwin.contains("brandCdList:");
                            cap.supportsCreatorId = pwin.contains("creatorId:");
                            cap.requiresIsActive = pwin.contains("isActive:");
                        }
                    }
                }
            }
        } catch (Exception ignored) {
            // Fallback heuristics based on URL pattern if static JS fetch fails
            cap.clientIpArray = webUrl.contains("kice-ap") || webUrl.contains("etax-ap")
                    || webUrl.contains("dh-series-l-ap") || webUrl.contains("walkerhill-ap")
                    || webUrl.contains("kevcs-ap") || webUrl.contains("thekary")
                    || webUrl.contains("lgopen-ap") || webUrl.contains("sugarmobile-ap")
                    || webUrl.contains("lgu-one-ap") || webUrl.contains("lghnh");
        }

        CachedBundleMeta meta = new CachedBundleMeta(apiBase, cap);
        bundleCache.put(webUrl, meta);
        return meta;
    }

    private void saveActivePassword(String secretFieldKey, String plainPw) {
        Map<String, String> secrets = secretService.readSecretMap(SECRETS_KEY);
        secrets.put(secretFieldKey, secretService.encryptSecret(CRYPTO_DOMAIN, plainPw));
        secretService.writeSecretMap(SECRETS_KEY, secrets);
    }

    // ==================== Resolution & Parsing Helpers ====================

    private ResolvedTarget resolveTarget(
            ApRuntimeConfig cfg, String customerName, String explicitWebUrl, String explicitApiBaseUrl) {
        ResolvedTarget rt = new ResolvedTarget();
        String cn = str(customerName);
        String explicitNorm = normalizeWebUrl(explicitWebUrl);
        String dialPlanNorm = explicitNorm.isEmpty() ? resolveWebUrlForCustomer(cn) : "";

        ApRegistryEntryDto reg = findRegistryEntry(cfg, cn, !explicitNorm.isEmpty() ? explicitNorm : dialPlanNorm);
        ApOverrideDto ov = findOverride(cfg, cn, !explicitNorm.isEmpty() ? explicitNorm : (reg != null ? reg.webUrl : dialPlanNorm));

        String webUrl = explicitNorm;
        if (webUrl.isEmpty() && reg != null && !reg.webUrl.isEmpty()) webUrl = reg.webUrl;
        if (webUrl.isEmpty() && ov != null && !ov.overrideApUrl.isEmpty()) webUrl = ov.overrideApUrl;
        if (webUrl.isEmpty()) webUrl = dialPlanNorm;

        // Re-check registry by final webUrl in case center matched via dialplan URL
        if (reg == null && !webUrl.isEmpty()) {
            reg = findRegistryEntry(cfg, "", webUrl);
        }

        rt.webUrl = webUrl;
        rt.apiBaseUrl = !str(explicitApiBaseUrl).isEmpty()
                ? MediaHttpSupport.normalizeBaseUrl(explicitApiBaseUrl)
                : (reg != null ? str(reg.apiBaseUrl) : "");

        if (reg != null && !reg.enabled) {
            rt.enabled = false;
            rt.skipReason = !reg.notes.isEmpty() ? reg.notes : "AP 연동이 비활성화/제외된 AP입니다.";
        } else if (ov != null && !ov.enabled) {
            rt.enabled = false;
            rt.skipReason = !ov.notes.isEmpty() ? ov.notes : "AP 연동이 비활성화/제외된 센터입니다.";
        } else {
            rt.enabled = true;
        }

        if (reg != null && !reg.username.isEmpty()) {
            rt.username = reg.username;
        } else if (ov != null && !ov.username.isEmpty()) {
            rt.username = ov.username;
        } else {
            rt.username = cfg.defaultUsername;
        }

        rt.primaryPassword = resolvePrimaryPassword(cfg, reg, ov);
        return rt;
    }

    private ResolvedTarget requireEnabledTarget(ApRuntimeConfig cfg, String customerName, String explicitOverrideUrl) {
        ResolvedTarget rt = resolveTarget(cfg, customerName, explicitOverrideUrl, "");
        if (!rt.enabled) {
            throw new IllegalStateException(!rt.skipReason.isEmpty() ? rt.skipReason : "AP 연동이 비활성화/제외된 센터입니다.");
        }
        if (rt.webUrl.isEmpty()) {
            throw new IllegalStateException("등록된 AP URL이 없습니다 (" + str(customerName) + ").");
        }
        return rt;
    }

    private ApRegistryEntryDto findRegistryEntry(ApRuntimeConfig cfg, String customerName, String webUrl) {
        if (cfg == null || cfg.registryEntries == null) return null;
        String cn = str(customerName);
        String wu = normalizeWebUrl(webUrl);
        if (!cn.isEmpty()) {
            for (ApRegistryEntryDto e : cfg.registryEntries) {
                if (e != null && e.centers != null && e.centers.stream().anyMatch(c -> cn.equalsIgnoreCase(str(c)))) {
                    return e;
                }
            }
        }
        if (!wu.isEmpty()) {
            for (ApRegistryEntryDto e : cfg.registryEntries) {
                if (e != null && wu.equalsIgnoreCase(normalizeWebUrl(e.webUrl))) {
                    return e;
                }
            }
        }
        return null;
    }

    public Map<String, String> resolveBrowserApUrlsByCustomer() {
        Map<String, String> out = new LinkedHashMap<>(dialPlanService.loadApUrlsByCustomerKey());
        ApRuntimeConfig cfg = loadConfig();
        if (cfg.overrides != null) {
            for (ApOverrideDto ov : cfg.overrides) {
                if (ov == null) continue;
                String cname = str(ov.customerName).toLowerCase(Locale.ROOT);
                String overrideUrl = str(ov.overrideApUrl);
                if (!cname.isEmpty() && !overrideUrl.isEmpty()) {
                    out.put(cname, overrideUrl);
                }
            }
        }
        if (cfg.registryEntries != null) {
            for (ApRegistryEntryDto e : cfg.registryEntries) {
                if (e == null || str(e.webUrl).isEmpty() || e.centers == null) continue;
                String display = strOr(e.displayUrl, e.webUrl);
                for (String cn : e.centers) {
                    String k = str(cn).toLowerCase(Locale.ROOT);
                    if (!k.isEmpty()) out.put(k, display);
                }
            }
        }
        return out;
    }

    public String resolveWebUrlForCustomer(String customerName) {
        String raw = dialPlanService.findApUrlForCustomer(customerName);
        return normalizeWebUrl(raw);
    }

    private ApOverrideDto findOverride(ApRuntimeConfig cfg, String customerName, String webUrl) {
        if (cfg == null || cfg.overrides == null) return null;
        String cn = str(customerName);
        String wu = normalizeWebUrl(webUrl);
        for (ApOverrideDto ov : cfg.overrides) {
            if (!cn.isEmpty() && cn.equalsIgnoreCase(str(ov.customerName))) {
                return ov;
            }
        }
        if (!wu.isEmpty()) {
            for (ApOverrideDto ov : cfg.overrides) {
                if (wu.equalsIgnoreCase(normalizeWebUrl(ov.overrideApUrl))) {
                    return ov;
                }
            }
        }
        return null;
    }

    private String resolvePrimaryPassword(ApRuntimeConfig cfg, ApRegistryEntryDto reg, ApOverrideDto ov) {
        Map<String, String> secrets = null;
        if (reg != null && reg.hasPassword) {
            secrets = secretService.readSecretMap(SECRETS_KEY);
            String decrypted = secretService.decryptSecret(CRYPTO_DOMAIN, secrets.get(registrySecretKey(reg.webUrl)));
            if (!decrypted.isEmpty()) return decrypted;
        }
        if (ov != null && ov.hasPassword) {
            if (secrets == null) secrets = secretService.readSecretMap(SECRETS_KEY);
            String decrypted = secretService.decryptSecret(CRYPTO_DOMAIN, secrets.get(overrideSecretKey(ov.customerName, ov.overrideApUrl)));
            if (!decrypted.isEmpty()) return decrypted;
        }
        return cfg.defaultPassword;
    }

    private static String registrySecretKey(String normalizedWebUrl) {
        return "apPw::" + normalizeWebUrl(normalizedWebUrl).toLowerCase(Locale.ROOT);
    }

    private static String overrideSecretKey(String customerName, String overrideUrl) {
        String k = !str(customerName).isEmpty() ? str(customerName) : str(overrideUrl);
        return "overridePw::" + k.toLowerCase(Locale.ROOT);
    }

    private static String normalizeWebUrl(String raw) {
        String s = MediaHttpSupport.normalizeBaseUrl(raw);
        if (s.isEmpty()) return "";
        if (s.endsWith("/login")) s = s.substring(0, s.length() - 6);
        return MediaHttpSupport.normalizeBaseUrl(s);
    }

    private static String defaultApiBaseFromWebUrl(String webUrl) {
        String w = normalizeWebUrl(webUrl);
        if (w.contains(":12291")) return "https://nile-ap.lbucess.com";
        Matcher m = Pattern.compile("^(http://[^/:]+):(\\d+)$").matcher(w);
        if (m.find()) {
            try {
                int port = Integer.parseInt(m.group(2));
                if (port >= 12000 && port < 13000) {
                    return m.group(1) + ":" + (port + 2000);
                }
            } catch (NumberFormatException ignored) {
            }
        }
        return w;
    }

    private static String pickRotationNextPassword(String current, String primaryPw, String secondaryPw) {
        if (!secondaryPw.isEmpty() && !secondaryPw.equals(current)) {
            if (current.equals(primaryPw)) return secondaryPw;
        }
        if (!primaryPw.isEmpty() && !primaryPw.equals(current)) {
            return primaryPw;
        }
        return swapBang(current);
    }

    private static String swapBang(String pw) {
        if (pw == null || pw.isEmpty()) return "";
        if (pw.endsWith("!!")) return pw.substring(0, pw.length() - 1);
        if (pw.endsWith("!")) return pw + "!";
        return "";
    }

    private static ApCapabilitiesDto copyCapabilities(ApCapabilitiesDto src) {
        ApCapabilitiesDto d = new ApCapabilitiesDto();
        d.clientIpArray = src.clientIpArray;
        d.clientIpRequired = src.clientIpRequired;
        d.dnRequired = src.dnRequired;
        d.dnDuplicateCheckUi = src.dnDuplicateCheckUi;
        d.supportsWallboard = src.supportsWallboard;
        d.supportsDynamicOut = src.supportsDynamicOut;
        d.supportsCallNumber = src.supportsCallNumber;
        d.supportsTenantList = src.supportsTenantList;
        d.supportsBrandList = src.supportsBrandList;
        d.supportsCreatorId = src.supportsCreatorId;
        d.hasCtiPersonCheck = src.hasCtiPersonCheck;
        d.requiresIsActive = src.requiresIsActive;
        d.twoFaEnabled = src.twoFaEnabled;
        return d;
    }

    private static List<ApOptionDto> dedupeOptionsById(List<ApOptionDto> list) {
        Map<String, ApOptionDto> map = new LinkedHashMap<>();
        for (ApOptionDto o : list) {
            if (!o.id.isEmpty() && !map.containsKey(o.id)) map.put(o.id, o);
        }
        return new ArrayList<>(map.values());
    }

    private static ApAgentDto toApAgentDto(JsonNode n) {
        ApAgentDto d = new ApAgentDto();
        d.id = text(n, "_id");
        d.agentId = text(n, "agentId");
        d.agentNm = text(n, "agentNm");
        d.roleId = text(n, "roleId");
        d.role = text(n, "role");
        d.centerId = text(n, "centerId");
        d.orgId = text(n, "orgId");
        d.agentCtiId = text(n, "agentCtiId");
        d.agentDN = text(n, "agentDN");
        d.agentPg = text(n, "agentPg");
        d.clientIpList = extractClientIpList(n);
        d.clientIpRaw = extractClientIpRaw(n);
        d.agentSkill = textList(n, "agentSkill");
        d.miniDashboardViewList = textList(n, "miniDashboardViewList");
        d.isDynamicOut = strOr(text(n, "isDynamicOut"), "N");
        d.callNumber = textList(n, "callNumber");
        d.tenantCdList = textList(n, "tenantCdList");
        d.brandCdList = textList(n, "brandCdList");
        if (n.has("isActive") && n.get("isActive").isBoolean()) {
            d.isActive = n.get("isActive").asBoolean();
        }
        return d;
    }

    public static boolean isSystemAdminApAccount(ApAgentDto ag) {
        if (ag == null) return false;
        String rid = ag.roleId != null ? ag.roleId.trim().toUpperCase(Locale.ROOT) : "";
        String r = ag.role != null ? ag.role.trim().toLowerCase(Locale.ROOT) : "";
        return "R0000".equals(rid) || "sysadmin".equals(r) || "superadmin".equals(r);
    }

    private static List<String> extractClientIpList(JsonNode n) {
        JsonNode c = n.path("clientIp");
        if (c.isArray()) {
            List<String> out = new ArrayList<>();
            for (JsonNode x : c) {
                String s = x.asText("").trim();
                if (!s.isEmpty()) out.add(s);
            }
            return out;
        }
        String raw = c.asText("").trim();
        if (raw.isEmpty()) return new ArrayList<>();
        List<String> out = new ArrayList<>();
        for (String p : raw.split("[,\\s]+")) {
            if (!p.trim().isEmpty()) out.add(p.trim());
        }
        return out;
    }

    private static String extractClientIpRaw(JsonNode n) {
        JsonNode c = n.path("clientIp");
        if (c.isArray()) return String.join(", ", extractClientIpList(n));
        return c.asText("").trim();
    }

    private static List<String> textList(JsonNode n, String field) {
        JsonNode arr = n.path(field);
        List<String> out = new ArrayList<>();
        if (arr.isArray()) {
            for (JsonNode x : arr) {
                String s = x.asText("").trim();
                if (!s.isEmpty()) out.add(s);
            }
        }
        return out;
    }

    private static List<JsonNode> parseResultsArray(HttpResult res) {
        if (res.statusCode < 200 || res.statusCode >= 300) {
            throw new IllegalStateException("AP 조회 실패 (HTTP " + res.statusCode + "): " + res.previewBody());
        }
        JsonNode root = res.asJson();
        JsonNode results = root.path("result").path("results");
        if (!results.isArray()) {
            results = root.path("result");
        }
        List<JsonNode> out = new ArrayList<>();
        if (results.isArray()) {
            for (JsonNode x : results) out.add(x);
        }
        return out;
    }

    private static Map<String, String> bearerHeader(String token) {
        return Collections.singletonMap("Authorization", "Bearer " + token);
    }

    private static String extractToken(JsonNode root) {
        if (root == null) return "";
        String t = text(root, "acces_token");
        if (!t.isEmpty()) return t;
        t = text(root, "access_token");
        if (!t.isEmpty()) return t;
        t = text(root.path("result"), "acces_token");
        if (!t.isEmpty()) return t;
        return text(root.path("result"), "access_token");
    }

    private static boolean isApSuccess(HttpResult res) {
        if (res.statusCode < 200 || res.statusCode >= 300) return false;
        JsonNode root = safeJson(res.body);
        if (root == null) return true;
        String code = text(root, "code");
        return code.isEmpty() || code.startsWith("S");
    }

    private static String extractApMessage(HttpResult res) {
        JsonNode root = safeJson(res.body);
        if (root != null) {
            String code = text(root, "code");
            String msg = text(root, "message");
            if (!msg.isEmpty() || !code.isEmpty()) {
                return (code.isEmpty() ? "" : "[" + code + "] ") + msg;
            }
        }
        return "HTTP " + res.statusCode + ": " + res.previewBody();
    }

    private static JsonNode safeJson(String body) {
        try {
            return body != null && !body.trim().isEmpty() ? new com.fasterxml.jackson.databind.ObjectMapper().readTree(body) : null;
        } catch (Exception ex) {
            return null;
        }
    }

    private static String decodeUnicodeEscapes(String s) {
        if (s == null || !s.contains("\\u")) return s == null ? "" : s;
        Matcher m = RX_HEX_UNICODE.matcher(s);
        StringBuffer sb = new StringBuffer();
        while (m.find()) {
            try {
                char c = (char) Integer.parseInt(m.group(1), 16);
                m.appendReplacement(sb, Matcher.quoteReplacement(String.valueOf(c)));
            } catch (Exception ignored) {
            }
        }
        m.appendTail(sb);
        return sb.toString();
    }

    private static String photoForRole(String roleId) {
        if ("R0000".equals(roleId)) return "assets/images/avatars/sysadmin_profile.png";
        if ("R0001".equals(roleId) || "R0002".equals(roleId)) return "assets/images/avatars/admin_profile.png";
        return "assets/images/avatars/agent_profile.png";
    }

    private static List<String> cleanList(List<String> src) {
        if (src == null) return new ArrayList<>();
        List<String> out = new ArrayList<>();
        for (String s : src) {
            String t = str(s);
            if (!t.isEmpty() && !out.contains(t)) out.add(t);
        }
        return out;
    }

    private static String joinIps(List<String> src) {
        List<String> list = cleanList(src);
        return list.isEmpty() ? "" : String.join(",", list);
    }

    private static String encodeSegment(String s) {
        try {
            return java.net.URLEncoder.encode(str(s), "UTF-8").replace("+", "%20");
        } catch (Exception ex) {
            return str(s);
        }
    }

    private static String text(JsonNode n, String field) {
        if (n == null || n.isMissingNode() || n.isNull()) return "";
        JsonNode v = n.get(field);
        return (v == null || v.isNull()) ? "" : v.asText("").trim();
    }

    private static String str(Object o) {
        return o == null ? "" : String.valueOf(o).trim();
    }

    private static String strOr(Object o, String fallback) {
        String s = str(o);
        return s.isEmpty() ? fallback : s;
    }

    private static boolean notEmpty(String s) {
        return s != null && !s.trim().isEmpty();
    }

    public static class ApAgentHistoryRecord {
        public String agentId = "";
        public String agentNm = "";
        public String agentCtiId = "";
        public String agentDN = "";
        public String roleId = "";
        public String role = "";
        public boolean systemAdmin;
        public Boolean isActive;
        public long lastLoginAtMs = 0L;
        public int loginCount = 0;
    }

    public static class ApCustomerHistoryResult {
        public String customerName = "";
        public String webUrl = "";
        public boolean ok;
        public boolean skipped;
        public String skipReason = "";
        public String error = "";
        public List<ApAgentHistoryRecord> agents = new ArrayList<>();
    }

    public List<ApSyncTarget> listUniqueApSyncTargets() {
        ApRegistryResponse reg = getRegistry();
        List<ApSyncTarget> out = new ArrayList<>();
        for (ApRegistryEntryDto e : reg.entries) {
            if (e == null || str(e.webUrl).isEmpty() || e.centers == null || e.centers.isEmpty()) continue;
            ApSyncTarget t = new ApSyncTarget();
            t.webUrl = e.webUrl;
            t.primaryCustomer = e.centers.get(0);
            t.centers.addAll(e.centers);
            out.add(t);
        }
        return out;
    }

    public List<String> listCustomersWithApUrl() {
        ApRegistryResponse reg = getRegistry();
        List<String> out = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        for (ApRegistryEntryDto e : reg.entries) {
            if (e == null || !e.enabled || e.centers == null) continue;
            for (String cn : e.centers) {
                if (!str(cn).isEmpty() && seen.add(cn.toLowerCase(Locale.ROOT))) {
                    out.add(cn);
                }
            }
        }
        return out;
    }

    public ApCustomerHistoryResult fetchLoginHistoryForCustomer(String customerName, java.time.LocalDate fromDate, java.time.LocalDate toDate) {
        ApCustomerHistoryResult res = new ApCustomerHistoryResult();
        res.customerName = str(customerName);
        ApRuntimeConfig cfg = loadConfig();
        if (!cfg.enabled) {
            res.skipped = true;
            res.skipReason = "AP 연동 비활성";
            return res;
        }
        ResolvedTarget resolved = resolveTarget(cfg, res.customerName, "", "");
        res.webUrl = resolved.webUrl;
        if (!resolved.enabled) {
            res.skipped = true;
            res.skipReason = !resolved.skipReason.isEmpty() ? resolved.skipReason : "AP 연동 제외 센터";
            return res;
        }
        if (resolved.webUrl.isEmpty()) {
            res.skipped = true;
            res.skipReason = "AP URL 미등록";
            return res;
        }

        String user = resolved.username;
        String pw = resolved.primaryPassword;
        if (user.isEmpty() || pw.isEmpty()) {
            res.skipped = true;
            res.skipReason = "AP 계정 미설정";
            return res;
        }

        try {
            AuthResult auth = authenticate(
                    resolved.webUrl, resolved.apiBaseUrl, user, pw, cfg.secondaryPassword, cfg.autoRotatePassword, cfg.trustSelfSigned, false);
            if (auth.capabilities.twoFaEnabled) {
                res.skipped = true;
                res.skipReason = "2FA(OTP) 활성 AP";
                return res;
            }
            SessionClient api = new SessionClient(auth.apiBase, cfg.trustSelfSigned);
            Map<String, String> hdr = bearerHeader(auth.token);

            Map<String, ApAgentHistoryRecord> byAgentId = new LinkedHashMap<>();
            for (JsonNode n : parseResultsArray(api.get("/api/agents", hdr))) {
                ApAgentDto ag = toApAgentDto(n);
                if (ag.agentId.isEmpty()) continue;
                ApAgentHistoryRecord rec = new ApAgentHistoryRecord();
                rec.agentId = ag.agentId;
                rec.agentNm = ag.agentNm;
                rec.agentCtiId = ag.agentCtiId;
                rec.agentDN = ag.agentDN;
                rec.roleId = ag.roleId;
                rec.role = ag.role;
                rec.systemAdmin = isSystemAdminApAccount(ag);
                rec.isActive = ag.isActive;
                byAgentId.put(ag.agentId.toLowerCase(Locale.ROOT), rec);
            }

            java.time.format.DateTimeFormatter ymdFmt = java.time.format.DateTimeFormatter.ofPattern("yyyyMMdd");
            java.time.LocalDate curEnd = toDate;
            while (!curEnd.isBefore(fromDate)) {
                java.time.LocalDate curStart = curEnd.minusDays(29);
                if (curStart.isBefore(fromDate)) curStart = fromDate;
                String qs = "/api/agent-history?sortOrder=desc&limit=9999&date_from="
                        + curStart.format(ymdFmt) + "&date_to=" + curEnd.format(ymdFmt);
                HttpResult hRes = api.get(qs, hdr);
                if (hRes.statusCode >= 200 && hRes.statusCode < 300) {
                    List<JsonNode> rows = parseResultsArraySafe(hRes);
                    for (JsonNode r : rows) {
                        String aid = text(r, "agentId");
                        if (aid.isEmpty()) continue;
                        long tsMs = parseFlexibleTimestampMs(r.get("loginoutDt"));
                        if (tsMs <= 0L) {
                            tsMs = parseFlexibleTimestampMs(r.get("time_key"));
                        }
                        if (tsMs <= 0L) continue;
                        String k = aid.toLowerCase(Locale.ROOT);
                        ApAgentHistoryRecord rec = byAgentId.get(k);
                        if (rec == null) {
                            // Agent may have been deleted from /api/agents; ignore orphaned historical records
                            continue;
                        }
                        if (tsMs > rec.lastLoginAtMs) {
                            rec.lastLoginAtMs = tsMs;
                        }
                        rec.loginCount++;
                    }
                }
                curEnd = curStart.minusDays(1);
            }

            res.agents = new ArrayList<>(byAgentId.values());
            res.ok = true;
        } catch (Exception ex) {
            res.ok = false;
            res.error = ex.getMessage() != null ? ex.getMessage() : ex.getClass().getSimpleName();
        }
        return res;
    }

    private static List<JsonNode> parseResultsArraySafe(HttpResult res) {
        try {
            JsonNode root = res.asJson();
            JsonNode results = root.path("result").path("results");
            if (results.isArray()) {
                List<JsonNode> out = new ArrayList<>();
                for (JsonNode n : results) out.add(n);
                return out;
            }
            if (root.path("result").isArray()) {
                List<JsonNode> out = new ArrayList<>();
                for (JsonNode n : root.path("result")) out.add(n);
                return out;
            }
        } catch (Exception ignored) {
        }
        return Collections.emptyList();
    }

    private static long parseFlexibleTimestampMs(JsonNode node) {
        if (node == null || node.isMissingNode() || node.isNull()) return 0L;
        if (node.isNumber()) {
            long v = node.asLong(0L);
            if (v > 1_000_000_000_000L) return v;
            if (v > 1_000_000_000L) return v * 1000L;
            return 0L;
        }
        String s = node.asText("").trim();
        if (s.isEmpty()) return 0L;
        if (s.matches("^\\d{12,15}$")) {
            try { return Long.parseLong(s); } catch (Exception ignored) {}
        }
        if (s.matches("^\\d{10}$")) {
            try { return Long.parseLong(s) * 1000L; } catch (Exception ignored) {}
        }
        try {
            return java.time.Instant.parse(s).toEpochMilli();
        } catch (Exception ignored) {
        }
        try {
            String digits = s.replaceAll("[^0-9]", "");
            if (digits.length() >= 14) {
                java.time.LocalDateTime ldt = java.time.LocalDateTime.parse(
                        digits.substring(0, 14),
                        java.time.format.DateTimeFormatter.ofPattern("yyyyMMddHHmmss"));
                return ldt.atZone(java.time.ZoneId.of("Asia/Seoul")).toInstant().toEpochMilli();
            }
            if (digits.length() == 8) {
                java.time.LocalDate ld = java.time.LocalDate.parse(
                        digits, java.time.format.DateTimeFormatter.ofPattern("yyyyMMdd"));
                return ld.atStartOfDay(java.time.ZoneId.of("Asia/Seoul")).toInstant().toEpochMilli();
            }
        } catch (Exception ignored) {
        }
        return 0L;
    }

    private static double round2(double v) {
        return Math.round(v * 100.0) / 100.0;
    }
}
