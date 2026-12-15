package com.gcti.portal.config;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.gcti.portal.dto.CommonDtos.ApiErrorResponse;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Collections;
import javax.servlet.FilterChain;
import javax.servlet.ServletException;
import javax.servlet.http.HttpServletRequest;
import javax.servlet.http.HttpServletResponse;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Authenticates localhost-only service-to-service calls under /api/internal/**
 * via X-Internal-Api-Key header (constant-time comparison).
 * Rejects any proxied (X-Forwarded-For / X-Real-IP) or non-loopback requests.
 */
@Component
public class InternalApiKeyFilter extends OncePerRequestFilter {

    public static final String HEADER_API_KEY = "X-Internal-Api-Key";
    public static final String HEADER_ACTOR = "X-Actor";

    private final PortalProperties portalProps;
    private final ObjectMapper objectMapper = new ObjectMapper();

    public InternalApiKeyFilter(PortalProperties portalProps) {
        this.portalProps = portalProps;
    }

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain) throws ServletException, IOException {

        String uri = request.getRequestURI();
        if (uri == null || !uri.startsWith("/api/internal/")) {
            filterChain.doFilter(request, response);
            return;
        }

        // Defense in depth: strictly require direct loopback without reverse-proxy forwarding headers
        String remoteAddr = request.getRemoteAddr();
        boolean isLoopback = "127.0.0.1".equals(remoteAddr)
                || "::1".equals(remoteAddr)
                || "0:0:0:0:0:0:0:1".equals(remoteAddr);
        String xff = request.getHeader("X-Forwarded-For");
        String xri = request.getHeader("X-Real-IP");
        if (!isLoopback || (xff != null && !xff.trim().isEmpty()) || (xri != null && !xri.trim().isEmpty())) {
            writeError(response, HttpServletResponse.SC_FORBIDDEN,
                    "내부 API는 로컬 루프백(127.0.0.1) 직접 호출만 허용됩니다.", uri);
            return;
        }

        String configuredKey = portalProps.getInternalApiKey();
        if (configuredKey == null || configuredKey.trim().isEmpty()) {
            writeError(response, HttpServletResponse.SC_SERVICE_UNAVAILABLE,
                    "TelOps 내부 API 키(portal.internal-api-key)가 설정되지 않았습니다.", uri);
            return;
        }

        String provided = request.getHeader(HEADER_API_KEY);
        if (provided == null || provided.trim().isEmpty()) {
            writeError(response, HttpServletResponse.SC_UNAUTHORIZED,
                    "X-Internal-Api-Key 헤더가 필요합니다.", uri);
            return;
        }

        boolean matched = MessageDigest.isEqual(
                configuredKey.trim().getBytes(StandardCharsets.UTF_8),
                provided.trim().getBytes(StandardCharsets.UTF_8));
        if (!matched) {
            writeError(response, HttpServletResponse.SC_FORBIDDEN,
                    "유효하지 않은 X-Internal-Api-Key 입니다.", uri);
            return;
        }

        String rawActor = request.getHeader(HEADER_ACTOR);
        String actor = (rawActor != null && !rawActor.trim().isEmpty())
                ? rawActor.trim().replaceAll("[^a-zA-Z0-9._@-]", "").substring(0, Math.min(rawActor.trim().replaceAll("[^a-zA-Z0-9._@-]", "").length(), 60))
                : "wise-studio";
        if (actor.isEmpty()) {
            actor = "wise-studio";
        }

        UsernamePasswordAuthenticationToken auth = new UsernamePasswordAuthenticationToken(
                actor,
                null,
                Collections.singletonList(new SimpleGrantedAuthority("ROLE_INTERNAL_API")));
        SecurityContextHolder.getContext().setAuthentication(auth);

        filterChain.doFilter(request, response);
    }

    private void writeError(HttpServletResponse res, int status, String message, String path) throws IOException {
        res.setStatus(status);
        res.setCharacterEncoding(StandardCharsets.UTF_8.name());
        res.setContentType(MediaType.APPLICATION_JSON_VALUE);
        res.getWriter().write(objectMapper.writeValueAsString(new ApiErrorResponse(message, message, path)));
    }
}
