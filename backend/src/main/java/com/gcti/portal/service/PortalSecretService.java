package com.gcti.portal.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.gcti.portal.config.PortalProperties;
import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.security.interfaces.RSAPublicKey;
import java.security.spec.RSAPublicKeySpec;
import java.util.Arrays;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * Shared AES-GCM secret encryption/decryption & JSONB settings persistence helper,
 * plus RSA PKCS#1 v1.5 hex encryption used by external web connectors (Recsee).
 */
@Service
public class PortalSecretService {

    public static final String ENC_PREFIX = "enc:v1:";

    private final JdbcTemplate jdbc;
    private final PortalProperties portalProps;
    private final AuditService auditService;
    private final ObjectMapper mapper = new ObjectMapper();
    private final SecureRandom random = new SecureRandom();

    public PortalSecretService(JdbcTemplate jdbc, PortalProperties portalProps, AuditService auditService) {
        this.jdbc = jdbc;
        this.portalProps = portalProps;
        this.auditService = auditService;
    }

    public SecretKeySpec deriveAesKey(String domainPrefix) throws Exception {
        String secret = portalProps != null && notEmpty(portalProps.getJwtSecret())
                ? portalProps.getJwtSecret()
                : "CallInfraPortalJwtSecretKeyChangeMeInProd2026!";
        String prefix = domainPrefix != null ? domainPrefix : "portal:";
        MessageDigest sha = MessageDigest.getInstance("SHA-256");
        byte[] digest = sha.digest((prefix + secret).getBytes(StandardCharsets.UTF_8));
        return new SecretKeySpec(Arrays.copyOf(digest, 16), "AES");
    }

    public String encryptSecret(String domainPrefix, String plain) {
        if (!notEmpty(plain)) return "";
        try {
            byte[] iv = new byte[12];
            random.nextBytes(iv);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, deriveAesKey(domainPrefix), new GCMParameterSpec(128, iv));
            byte[] enc = cipher.doFinal(plain.getBytes(StandardCharsets.UTF_8));
            byte[] combined = new byte[iv.length + enc.length];
            System.arraycopy(iv, 0, combined, 0, iv.length);
            System.arraycopy(enc, 0, combined, iv.length, enc.length);
            return ENC_PREFIX + Base64.getEncoder().encodeToString(combined);
        } catch (Exception ex) {
            throw new IllegalStateException("비밀 정보 암호화 실패: " + ex.getMessage(), ex);
        }
    }

    public String decryptSecret(String domainPrefix, String stored) {
        if (!notEmpty(stored)) return "";
        if (!stored.startsWith(ENC_PREFIX)) return stored;
        try {
            byte[] combined = Base64.getDecoder().decode(stored.substring(ENC_PREFIX.length()));
            byte[] iv = Arrays.copyOfRange(combined, 0, 12);
            byte[] enc = Arrays.copyOfRange(combined, 12, combined.length);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, deriveAesKey(domainPrefix), new GCMParameterSpec(128, iv));
            return new String(cipher.doFinal(enc), StandardCharsets.UTF_8);
        } catch (Exception ex) {
            return "";
        }
    }

    public Map<String, Object> readSettingMap(String settingKey) {
        List<String> rows = jdbc.query(
                "SELECT setting_value::text FROM portal_settings WHERE setting_key = ?",
                (rs, rn) -> rs.getString(1), settingKey);
        if (rows.isEmpty()) return new LinkedHashMap<>();
        try {
            Map<String, Object> m = mapper.readValue(rows.get(0), new TypeReference<LinkedHashMap<String, Object>>() {});
            return m != null ? m : new LinkedHashMap<>();
        } catch (Exception ex) {
            return new LinkedHashMap<>();
        }
    }

    public void writeSettingMap(String settingKey, Map<String, ?> value, String operator) {
        try {
            String json = mapper.writeValueAsString(value != null ? value : new LinkedHashMap<>());
            String op = notEmpty(operator) ? operator.trim() : auditService.currentUsername();
            jdbc.update(
                    "INSERT INTO portal_settings (setting_key, setting_value, updated_by, updated_at) "
                    + "VALUES (?, ?::jsonb, ?, NOW()) "
                    + "ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value, updated_by = EXCLUDED.updated_by, updated_at = NOW()",
                    settingKey, json, op);
        } catch (Exception ex) {
            throw new IllegalStateException("설정 저장 실패 (" + settingKey + "): " + ex.getMessage(), ex);
        }
    }

    public Map<String, String> readSecretMap(String secretKey) {
        List<String> rows = jdbc.query(
                "SELECT setting_value::text FROM portal_settings WHERE setting_key = ?",
                (rs, rn) -> rs.getString(1), secretKey);
        if (rows.isEmpty()) return new LinkedHashMap<>();
        try {
            Map<String, String> m = mapper.readValue(rows.get(0), new TypeReference<LinkedHashMap<String, String>>() {});
            return m != null ? m : new LinkedHashMap<>();
        } catch (Exception ex) {
            return new LinkedHashMap<>();
        }
    }

    public void writeSecretMap(String secretKey, Map<String, String> value) {
        writeSettingMap(secretKey, value, auditService.currentUsername());
    }

    public void savePasswordSecretFromMap(Map<String, Object> configMap, String secretKey, String domainPrefix) {
        if (configMap == null) return;
        Map<String, String> existing = readSecretMap(secretKey);
        boolean changed = false;

        Object clearPw = configMap.remove("clearPassword");
        configMap.remove("passwordEnc");
        configMap.remove("hasPassword");
        configMap.remove("configured");

        if (Boolean.TRUE.equals(clearPw)) {
            existing.remove("passwordEnc");
            changed = true;
        }
        Object rawPw = configMap.remove("password");
        if (rawPw != null) {
            String pw = String.valueOf(rawPw);
            if (!pw.isEmpty()) {
                existing.put("passwordEnc", encryptSecret(domainPrefix, pw));
                changed = true;
            }
        }
        if (changed) {
            writeSecretMap(secretKey, existing);
        }
    }

    public String loadDecryptedPassword(String secretKey, String domainPrefix) {
        Map<String, String> secrets = readSecretMap(secretKey);
        return decryptSecret(domainPrefix, secrets.get("passwordEnc"));
    }

    public boolean hasStoredPassword(String secretKey) {
        Map<String, String> secrets = readSecretMap(secretKey);
        return notEmpty(secrets.get("passwordEnc"));
    }

    public static String rsaEncryptHex(String modulusHex, String exponentHex, String plainText) {
        if (!notEmpty(modulusHex) || !notEmpty(exponentHex)) {
            throw new IllegalArgumentException("RSA 공개키(Modulus/Exponent)가 비어 있습니다.");
        }
        try {
            String modClean = modulusHex.trim();
            BigInteger mod = new BigInteger(modClean, 16);
            BigInteger exp = new BigInteger(exponentHex.trim(), 16);
            RSAPublicKey pubKey = (RSAPublicKey) KeyFactory.getInstance("RSA")
                    .generatePublic(new RSAPublicKeySpec(mod, exp));

            Cipher cipher = Cipher.getInstance("RSA/ECB/PKCS1Padding");
            cipher.init(Cipher.ENCRYPT_MODE, pubKey);
            byte[] encrypted = cipher.doFinal(plainText.getBytes(StandardCharsets.UTF_8));
            String hex = new BigInteger(1, encrypted).toString(16).toLowerCase(Locale.ROOT);
            int targetHexLen = (pubKey.getModulus().bitLength() + 3) / 4;
            if (modClean.length() > targetHexLen) {
                targetHexLen = modClean.length();
            }
            StringBuilder sb = new StringBuilder(targetHexLen);
            for (int i = hex.length(); i < targetHexLen; i++) {
                sb.append('0');
            }
            sb.append(hex);
            return sb.toString();
        } catch (Exception ex) {
            throw new IllegalStateException("RSA 암호화 실패: " + ex.getMessage(), ex);
        }
    }

    private static boolean notEmpty(String s) {
        return s != null && !s.trim().isEmpty();
    }
}
