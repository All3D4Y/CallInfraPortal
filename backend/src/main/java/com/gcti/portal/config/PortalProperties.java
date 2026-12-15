package com.gcti.portal.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "portal")
public class PortalProperties {
    private String jwtSecret = "CallInfraPortalJwtSecretKeyChangeMeInProd2026!";
    private int jwtExpirationHours = 24;
    private String seedDir = "../seed";
    private int maxBackups = 20;
    private String internalApiKey = "";
    private Snapshot snapshot = new Snapshot();

    public static class Snapshot {
        private String autoCron = "0 0 3 * * MON";
        private int autoMaxKeep = 60;
        private int ckptMaxKeep = 10;

        public String getAutoCron() { return autoCron; }
        public void setAutoCron(String autoCron) { this.autoCron = autoCron; }
        public int getAutoMaxKeep() { return autoMaxKeep; }
        public void setAutoMaxKeep(int autoMaxKeep) { this.autoMaxKeep = autoMaxKeep; }
        public int getCkptMaxKeep() { return ckptMaxKeep; }
        public void setCkptMaxKeep(int ckptMaxKeep) { this.ckptMaxKeep = ckptMaxKeep; }
    }

    public String getJwtSecret() { return jwtSecret; }
    public void setJwtSecret(String jwtSecret) { this.jwtSecret = jwtSecret; }
    public int getJwtExpirationHours() { return jwtExpirationHours; }
    public void setJwtExpirationHours(int jwtExpirationHours) { this.jwtExpirationHours = jwtExpirationHours; }
    public String getSeedDir() { return seedDir; }
    public void setSeedDir(String seedDir) { this.seedDir = seedDir; }
    public int getMaxBackups() { return maxBackups; }
    public void setMaxBackups(int maxBackups) { this.maxBackups = maxBackups; }
    public String getInternalApiKey() { return internalApiKey; }
    public void setInternalApiKey(String internalApiKey) { this.internalApiKey = internalApiKey != null ? internalApiKey : ""; }
    public Snapshot getSnapshot() { return snapshot; }
    public void setSnapshot(Snapshot snapshot) { this.snapshot = snapshot != null ? snapshot : new Snapshot(); }
}
