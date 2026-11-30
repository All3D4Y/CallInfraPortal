package com.gcti.portal.config;

import io.jsonwebtoken.Claims;
import java.io.IOException;
import java.util.Collections;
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

    private final JwtTokenProvider tokenProvider;
    private final JdbcTemplate jdbcTemplate;

    public JwtAuthFilter(JwtTokenProvider tokenProvider, JdbcTemplate jdbcTemplate) {
        this.tokenProvider = tokenProvider;
        this.jdbcTemplate = jdbcTemplate;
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
                        }
                    }
                }
            } catch (Exception ignored) {
                SecurityContextHolder.clearContext();
            }
        }

        filterChain.doFilter(request, response);
    }
}
