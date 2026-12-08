package com.gcti.portal.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.gcti.portal.ccp.service.GenesysStatManager;
import com.gcti.portal.config.GenesysProperties;
import com.gcti.portal.dto.CommonDtos.ConnectRequest;
import com.gcti.portal.dto.SettingsDtos.PortalSettingsResponse;
import com.gcti.portal.dto.SettingsDtos.PortalSettingsUpdateRequest;
import com.gcti.portal.psdk.GenesysSessionManager;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import javax.annotation.PostConstruct;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class SettingsService {

    private final JdbcTemplate jdbc;
    private final GenesysProperties genesysProps;
    private final GenesysSessionManager sessionManager;
    private final GenesysStatManager statManager;
    private final AuditService auditService;
    private final ObjectMapper mapper = new ObjectMapper();

    public SettingsService(
            JdbcTemplate jdbc,
            GenesysProperties genesysProps,
            GenesysSessionManager sessionManager,
            GenesysStatManager statManager,
            AuditService auditService) {
        this.jdbc = jdbc;
        this.genesysProps = genesysProps;
        this.sessionManager = sessionManager;
        this.statManager = statManager;
        this.auditService = auditService;
    }

    @PostConstruct
    public void loadGenesysOverridesOnStartup() {
        try {
            Map<String, Object> saved = readSetting("genesys.config");
            if (!saved.isEmpty()) {
                ConnectRequest cr = toConnectRequest(saved);
                sessionManager.applySettingsWithoutConnect(cr);
            }
            Map<String, Object> statSaved = readSetting("ccp.statserver");
            if (!statSaved.isEmpty()) {
                statManager.applySettingsWithoutConnect(statSaved);
            }
        } catch (Exception ignored) {
        }
    }

    public PortalSettingsResponse getAllSettings() {
        PortalSettingsResponse resp = new PortalSettingsResponse();

        Map<String, Object> genesys = new LinkedHashMap<>();
        ConnectRequest cur = sessionManager.getCurrentConfigSnapshot();
        genesys.put("primaryHost", cur.primaryHost);
        genesys.put("primaryPort", cur.primaryPort);
        genesys.put("backupHost", cur.backupHost);
        genesys.put("backupPort", cur.backupPort);
        genesys.put("userName", cur.userName);
        genesys.put("clientName", cur.clientName);
        genesys.put("switchName", genesysProps.getSwitchName());
        genesys.put("stringsEncoding", genesysProps.getStringsEncoding());
        resp.genesys = genesys;

        resp.statServer = statManager.getCurrentSettingsSnapshot();

        Map<String, Object> oxe = readSetting("oxe.defaults");
        if (oxe.isEmpty()) {
            oxe.put("defaultNode", 1);
            oxe.put("sshHostA", "10.62.130.34");
            oxe.put("sshHostB", "10.62.130.36");
            oxe.put("sshEnabled", false);
        }
        resp.oxe = oxe;

        Map<String, Object> recsee = readSetting("recsee.config");
        if (recsee.isEmpty()) {
            recsee.put("enabled", true);
            recsee.put("baseUrl", "https://10.62.130.219/recsee3p");
            recsee.put("username", "");
            recsee.put("trustSelfSigned", true);
        }
        resp.recsee = recsee;

        Map<String, Object> recseeDb = readSetting("recsee.db.config");
        if (recseeDb.isEmpty()) {
            recseeDb.put("enabled", true);
            recseeDb.put("host", "10.62.130.219");
            recseeDb.put("port", 5432);
            recseeDb.put("database", "recsee3p");
            recseeDb.put("username", "postgres");
            recseeDb.put("statementTimeoutMs", 15000);
        }
        resp.recseeDb = recseeDb;

        Map<String, Object> stt = readSetting("stt.config");
        if (stt.isEmpty()) {
            stt.put("enabled", true);
            stt.put("baseUrl", "https://voistore.lbucess.com:8443");
            stt.put("username", "");
            stt.put("defaultRecId", "210101");
            stt.put("defaultTrigger", "265");
            stt.put("defaultExtIp", "0.0.0.0");
            stt.put("defaultAuthType", "1000");
            stt.put("defaultUserPw", "ucess1!");
            stt.put("forceDuplicateLogin", true);
            stt.put("trustSelfSigned", true);
        }
        resp.stt = stt;

        Map<String, Object> ap = readSetting("ap.config");
        if (ap.isEmpty()) {
            ap.put("enabled", true);
            ap.put("defaultUsername", "UP001");
            ap.put("autoRotatePassword", true);
            ap.put("trustSelfSigned", true);
            ap.put("defaultDnFallback", "00000");
        }
        resp.ap = ap;

        Map<String, Object> ui = readSetting("ui.defaults");
        if (ui.isEmpty()) {
            ui.put("defaultTheme", "antigravity-light");
            ui.put("bulkWarnThreshold", 50);
        }
        resp.ui = ui;
        return resp;
    }

    @Transactional
    public PortalSettingsResponse updateSettings(PortalSettingsUpdateRequest req) {
        String user = auditService.currentUsername();
        if (req != null && req.genesys != null && !req.genesys.isEmpty()) {
            Map<String, Object> toSave = new LinkedHashMap<>(req.genesys);
            // Never return raw password in API, but apply if provided
            ConnectRequest cr = toConnectRequest(toSave);
            sessionManager.applySettingsWithoutConnect(cr);
            toSave.remove("password");
            upsertSetting("genesys.config", toSave, user);
        }
        if (req != null && req.statServer != null && !req.statServer.isEmpty()) {
            Map<String, Object> stSave = new LinkedHashMap<>(req.statServer);
            statManager.applySettingsWithoutConnect(stSave);
            upsertSetting("ccp.statserver", stSave, user);
        }
        if (req != null && req.oxe != null && !req.oxe.isEmpty()) {
            upsertSetting("oxe.defaults", req.oxe, user);
        }
        if (req != null && req.recsee != null && !req.recsee.isEmpty()) {
            upsertSetting("recsee.config", req.recsee, user);
        }
        if (req != null && req.recseeDb != null && !req.recseeDb.isEmpty()) {
            upsertSetting("recsee.db.config", req.recseeDb, user);
        }
        if (req != null && req.stt != null && !req.stt.isEmpty()) {
            upsertSetting("stt.config", req.stt, user);
        }
        if (req != null && req.ap != null && !req.ap.isEmpty()) {
            upsertSetting("ap.config", req.ap, user);
        }
        if (req != null && req.ui != null && !req.ui.isEmpty()) {
            upsertSetting("ui.defaults", req.ui, user);
        }
        auditService.recordSimple("UPDATE", "Portal", "Settings", "portal_settings", "", "", "시스템 설정 업데이트");
        return getAllSettings();
    }

    private Map<String, Object> readSetting(String key) {
        List<String> list = jdbc.query(
                "SELECT setting_value::text FROM portal_settings WHERE setting_key = ?",
                (rs, rn) -> rs.getString(1), key);
        if (list.isEmpty()) return new LinkedHashMap<>();
        try {
            return mapper.readValue(list.get(0), new TypeReference<Map<String, Object>>() {});
        } catch (Exception ex) {
            return new LinkedHashMap<>();
        }
    }

    private void upsertSetting(String key, Map<String, Object> val, String user) {
        try {
            String json = mapper.writeValueAsString(val);
            jdbc.update(
                "INSERT INTO portal_settings (setting_key, setting_value, updated_by, updated_at) VALUES (?, ?::jsonb, ?, NOW()) "
                + "ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value, updated_by = EXCLUDED.updated_by, updated_at = NOW()",
                key, json, user);
        } catch (Exception ex) {
            throw new IllegalStateException("설정 저장 실패: " + ex.getMessage(), ex);
        }
    }

    private static ConnectRequest toConnectRequest(Map<String, Object> map) {
        ConnectRequest cr = new ConnectRequest();
        if (map.get("primaryHost") != null) cr.primaryHost = String.valueOf(map.get("primaryHost"));
        if (map.get("primaryPort") != null) cr.primaryPort = toInt(map.get("primaryPort"));
        if (map.get("backupHost") != null) cr.backupHost = String.valueOf(map.get("backupHost"));
        if (map.get("backupPort") != null) cr.backupPort = toInt(map.get("backupPort"));
        if (map.get("userName") != null) cr.userName = String.valueOf(map.get("userName"));
        if (map.get("password") != null) cr.password = String.valueOf(map.get("password"));
        if (map.get("clientName") != null) cr.clientName = String.valueOf(map.get("clientName"));
        return cr;
    }

    private static Integer toInt(Object o) {
        try {
            return Integer.parseInt(String.valueOf(o).trim());
        } catch (Exception ex) {
            return null;
        }
    }
}
