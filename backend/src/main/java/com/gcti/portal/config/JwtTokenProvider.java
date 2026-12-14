package com.gcti.portal.config;

import io.jsonwebtoken.Claims;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.SignatureAlgorithm;
import io.jsonwebtoken.security.Keys;
import java.nio.charset.StandardCharsets;
import java.security.Key;
import java.util.Date;
import org.springframework.stereotype.Component;

@Component
public class JwtTokenProvider {
    private final Key signingKey;
    private final long expirationMs;

    public JwtTokenProvider(PortalProperties props) {
        String raw = props.getJwtSecret() != null ? props.getJwtSecret() : "";
        byte[] bytes = raw.getBytes(StandardCharsets.UTF_8);
        if (bytes.length < 32) {
            byte[] padded = new byte[32];
            System.arraycopy(bytes, 0, padded, 0, bytes.length);
            bytes = padded;
        }
        this.signingKey = Keys.hmacShaKeyFor(bytes);
        this.expirationMs = Math.max(1, props.getJwtExpirationHours()) * 3600_000L;
    }

    public long getDefaultExpirationMs() {
        return expirationMs;
    }

    public String generateToken(String username, String role, String displayName) {
        return generateToken(username, role, displayName, expirationMs);
    }

    public String generateToken(String username, String role, String displayName, long customExpirationMs) {
        Date now = new Date();
        long ttl = customExpirationMs > 0 ? customExpirationMs : expirationMs;
        Date exp = new Date(now.getTime() + ttl);
        return Jwts.builder()
                .setSubject(username)
                .claim("role", role)
                .claim("displayName", displayName)
                .claim("tokenType", "ACCESS")
                .claim("iatMs", now.getTime())
                .setIssuedAt(now)
                .setExpiration(exp)
                .signWith(signingKey, SignatureAlgorithm.HS256)
                .compact();
    }

    public String generatePasswordSetupToken(String username, String role, String displayName) {
        Date now = new Date();
        Date exp = new Date(now.getTime() + 15 * 60_000L);
        return Jwts.builder()
                .setSubject(username)
                .claim("role", role)
                .claim("displayName", displayName)
                .claim("tokenType", "PASSWORD_SETUP")
                .setIssuedAt(now)
                .setExpiration(exp)
                .signWith(signingKey, SignatureAlgorithm.HS256)
                .compact();
    }

    public Claims parseClaims(String token) {
        return Jwts.parserBuilder()
                .setSigningKey(signingKey)
                .build()
                .parseClaimsJws(token)
                .getBody();
    }
}
