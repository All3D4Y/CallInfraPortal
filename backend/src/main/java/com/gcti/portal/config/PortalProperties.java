package com.gcti.portal.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "portal")
public class PortalProperties {
    private String jwtSecret = "CallInfraPortalJwtSecretKeyChangeMeInProd2026!";
    private int jwtExpirationHours = 24;
    private String seedDir = "../seed";
    private int maxBackups = 20;

    public String getJwtSecret() { return jwtSecret; }
    public void setJwtSecret(String jwtSecret) { this.jwtSecret = jwtSecret; }
    public int getJwtExpirationHours() { return jwtExpirationHours; }
    public void setJwtExpirationHours(int jwtExpirationHours) { this.jwtExpirationHours = jwtExpirationHours; }
    public String getSeedDir() { return seedDir; }
    public void setSeedDir(String seedDir) { this.seedDir = seedDir; }
    public int getMaxBackups() { return maxBackups; }
    public void setMaxBackups(int maxBackups) { this.maxBackups = maxBackups; }
}
