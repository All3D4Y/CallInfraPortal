package com.gcti.portal.config;

import com.gcti.portal.service.ActiveSessionService;
import io.jsonwebtoken.Claims;
import java.io.IOException;
import java.util.Collections;
import java.util.Date;
import java.util.List;
import java.util.Map;
import javax.servlet.FilterChain;
import javax.servlet.ServletException;
import javax.servlet.http.HttpServletRequest;
import javax.servlet.http.HttpServletResponse;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

@Component
public class JwtAuthFilter extends OncePerRequestFilter {

    public static final String ATTR_FORCE_LOGOUT = "call_infra_force_logout";

    private final JwtTokenProvider tokenProvider;
    private final JdbcTemplate jdbcTemplate;
    private final ActiveSessionService activeSessionService;

    public JwtAuthFilter(
            JwtTokenProvider tokenProvider,
            JdbcTemplate jdbcTemplate,
            ActiveSessionService activeSessionService) {
        this.tokenProvider = tokenProvider;
        this.jdbcTemplate = jdbcTemplate;
        this.activeSessionService = activeSessionService;
    }

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain) throws ServletException, IOException {

        String header = request.getHeader("Authorization");
        String token = null;
        if (header != null && header.startsWith("Bearer ")) {
            token = header.substring(7).trim();
        }

        if (token != null && !token.isEmpty()) {
            try {
                Claims claims = tokenProvider.parseClaims(token);
                String username = claims.getSubject();
                String role = claims.get("role", String.class);
                String tokenType = claims.get("tokenType", String.class);
                if (username != null && !username.isEmpty()) {
                    long tokenIatMs = resolveIssuedAtMs(claims);
                    if (!"PASSWORD_SETUP".equalsIgnoreCase(tokenType)
                            && activeSessionService.isTokenRevoked(username, tokenIatMs)) {
                        request.setAttribute(ATTR_FORCE_LOGOUT, Boolean.TRUE);
                        SecurityContextHolder.clearContext();
                    } else {
                        List<Map<String, Object>> rows = jdbcTemplate.queryForList(
                                "SELECT role, is_active, deleted_at FROM users WHERE username = ?",
                                username);
                        if (rows.isEmpty()) {
                            SecurityContextHolder.clearContext();
                        } else {
                            Map<String, Object> row = rows.get(0);
                            boolean isActive = Boolean.TRUE.equals(row.get("is_active"));
                            boolean notDeleted = row.get("deleted_at") == null;
                            if (!isActive || !notDeleted) {
                                SecurityContextHolder.clearContext();
                            } else if ("PASSWORD_SETUP".equalsIgnoreCase(tokenType)) {
                                String uri = request.getRequestURI();
                                if ("/api/auth/complete-initial-password".equals(uri)) {
                                    UsernamePasswordAuthenticationToken auth = new UsernamePasswordAuthenticationToken(
                                            username,
                                            null,
                                            Collections.singletonList(new SimpleGrantedAuthority("ROLE_PASSWORD_SETUP")));
                                    SecurityContextHolder.getContext().setAuthentication(auth);
                                } else {
                                    SecurityContextHolder.clearContext();
                                }
                            } else {
                                Object dbRoleObj = row.get("role");
                                String resolvedRole = dbRoleObj != null && !String.valueOf(dbRoleObj).trim().isEmpty()
                                        ? String.valueOf(dbRoleObj).trim()
                                        : (role != null && !role.isEmpty() ? role : "OPERATOR");
                                String granted = "ROLE_" + resolvedRole.toUpperCase();
                                UsernamePasswordAuthenticationToken auth = new UsernamePasswordAuthenticationToken(
                                        username,
                                        null,
                                        Collections.singletonList(new SimpleGrantedAuthority(granted)));
                                SecurityContextHolder.getContext().setAuthentication(auth);

                                Date exp = claims.getExpiration();
                                long expMs = exp != null ? exp.getTime() : 0L;
                                activeSessionService.touchAuthenticatedRequest(
                                        username,
                                        ActiveSessionService.resolveClientIp(request),
                                        request.getHeader("User-Agent"),
                                        expMs,
                                        request.getRequestURI());
                            }
                        }
                    }
                }
            } catch (Exception ignored) {
                SecurityContextHolder.clearContext();
            }
        }

        filterChain.doFilter(request, response);
    }

    private static long resolveIssuedAtMs(Claims claims) {
        Object raw = claims.get("iatMs");
        if (raw instanceof Number) {
            return ((Number) raw).longValue();
        }
        Date iat = claims.getIssuedAt();
        return iat != null ? iat.getTime() : 0L;
    }
}
