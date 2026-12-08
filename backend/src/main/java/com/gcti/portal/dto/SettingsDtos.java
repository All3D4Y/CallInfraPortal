package com.gcti.portal.dto;

import java.util.LinkedHashMap;
import java.util.Map;

public class SettingsDtos {
    public static class PortalSettingsResponse {
        public Map<String, Object> genesys = new LinkedHashMap<>();
        public Map<String, Object> statServer = new LinkedHashMap<>();
        public Map<String, Object> oxe = new LinkedHashMap<>();
        public Map<String, Object> recsee = new LinkedHashMap<>();
        public Map<String, Object> recseeDb = new LinkedHashMap<>();
        public Map<String, Object> stt = new LinkedHashMap<>();
        public Map<String, Object> ap = new LinkedHashMap<>();
        public Map<String, Object> ui = new LinkedHashMap<>();
    }

    public static class PortalSettingsUpdateRequest {
        public Map<String, Object> genesys;
        public Map<String, Object> statServer;
        public Map<String, Object> oxe;
        public Map<String, Object> recsee;
        public Map<String, Object> recseeDb;
        public Map<String, Object> stt;
        public Map<String, Object> ap;
        public Map<String, Object> ui;
    }
}
