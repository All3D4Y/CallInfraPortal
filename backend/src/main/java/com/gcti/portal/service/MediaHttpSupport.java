package com.gcti.portal.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.StringReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.security.cert.X509Certificate;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import javax.net.ssl.HostnameVerifier;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSocketFactory;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;
import javax.xml.parsers.DocumentBuilderFactory;
import org.w3c.dom.Document;
import org.xml.sax.InputSource;

/**
 * Lightweight, Java 8-native HTTP/HTTPS cookie-session client scoped per connector call.
 * Does NOT mutate global HttpsURLConnection defaults.
 */
public final class MediaHttpSupport {

    private static final SSLSocketFactory TRUST_ALL_SOCKET_FACTORY;
    private static final HostnameVerifier TRUST_ALL_HOSTNAME = (hostname, session) -> true;
    private static final ObjectMapper MAPPER = new ObjectMapper();

    static {
        try {
            SSLContext sc = SSLContext.getInstance("TLS");
            sc.init(null, new TrustManager[]{new X509TrustManager() {
                @Override
                public X509Certificate[] getAcceptedIssuers() {
                    return new X509Certificate[0];
                }

                @Override
                public void checkClientTrusted(X509Certificate[] certs, String authType) {
                }

                @Override
                public void checkServerTrusted(X509Certificate[] certs, String authType) {
                }
            }}, new SecureRandom());
            TRUST_ALL_SOCKET_FACTORY = sc.getSocketFactory();
        } catch (Exception ex) {
            throw new IllegalStateException("TLS 초기화 실패", ex);
        }
    }

    private MediaHttpSupport() {
    }

    public static String normalizeBaseUrl(String raw) {
        if (raw == null) return "";
        String s = raw.trim();
        while (s.endsWith("/")) {
            s = s.substring(0, s.length() - 1);
        }
        return s;
    }

    public static Document parseXmlSecure(String xml) {
        try {
            DocumentBuilderFactory dbf = DocumentBuilderFactory.newInstance();
            dbf.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
            dbf.setFeature("http://xml.org/sax/features/external-general-entities", false);
            dbf.setFeature("http://xml.org/sax/features/external-parameter-entities", false);
            dbf.setXIncludeAware(false);
            dbf.setExpandEntityReferences(false);
            return dbf.newDocumentBuilder().parse(new InputSource(new StringReader(xml)));
        } catch (Exception ex) {
            throw new IllegalStateException("XML 응답 파싱 실패: " + ex.getMessage(), ex);
        }
    }

    public static class HttpResult {
        public final int statusCode;
        public final String body;

        public HttpResult(int statusCode, String body) {
            this.statusCode = statusCode;
            this.body = body != null ? body : "";
        }

        public JsonNode asJson() {
            try {
                return MAPPER.readTree(body);
            } catch (Exception ex) {
                throw new IllegalStateException("JSON 응답 파싱 실패 (HTTP " + statusCode + "): " + previewBody(), ex);
            }
        }

        public String previewBody() {
            String t = body.trim();
            return t.length() > 300 ? t.substring(0, 300) + "..." : t;
        }
    }

    public static class SessionClient {
        private final String baseUrl;
        private final boolean trustSelfSigned;
        private final int connectTimeoutMs;
        private final int readTimeoutMs;
        private final Map<String, String> cookies = new LinkedHashMap<>();

        public SessionClient(String baseUrl, boolean trustSelfSigned) {
            this(baseUrl, trustSelfSigned, 10_000, 20_000);
        }

        public SessionClient(String baseUrl, boolean trustSelfSigned, int connectTimeoutMs, int readTimeoutMs) {
            this.baseUrl = normalizeBaseUrl(baseUrl);
            this.trustSelfSigned = trustSelfSigned;
            this.connectTimeoutMs = connectTimeoutMs;
            this.readTimeoutMs = readTimeoutMs;
            if (this.baseUrl.isEmpty() || (!this.baseUrl.startsWith("http://") && !this.baseUrl.startsWith("https://"))) {
                throw new IllegalArgumentException("올바른 HTTP(S) URL이 필요합니다: " + baseUrl);
            }
        }

        public HttpResult get(String path) {
            return execute("GET", path, null, null, null);
        }

        public HttpResult get(String path, Map<String, String> headers) {
            return execute("GET", path, null, null, headers);
        }

        public HttpResult postForm(String path, Map<String, String> params) {
            StringBuilder sb = new StringBuilder();
            if (params != null) {
                boolean first = true;
                for (Map.Entry<String, String> entry : params.entrySet()) {
                    if (!first) sb.append('&');
                    first = false;
                    try {
                        sb.append(URLEncoder.encode(entry.getKey(), "UTF-8"));
                        sb.append('=');
                        sb.append(URLEncoder.encode(entry.getValue() != null ? entry.getValue() : "", "UTF-8"));
                    } catch (Exception ex) {
                        throw new IllegalStateException(ex);
                    }
                }
            }
            return execute("POST", path, "application/x-www-form-urlencoded; charset=UTF-8",
                    sb.toString().getBytes(StandardCharsets.UTF_8), null);
        }

        public HttpResult postJson(String path, Object payload) {
            return postJson(path, payload, null);
        }

        public HttpResult postJson(String path, Object payload, Map<String, String> headers) {
            try {
                byte[] bytes = MAPPER.writeValueAsString(payload != null ? payload : new LinkedHashMap<>())
                        .getBytes(StandardCharsets.UTF_8);
                return execute("POST", path, "application/json; charset=UTF-8", bytes, headers);
            } catch (Exception ex) {
                throw new IllegalStateException("JSON 요청 직렬화 실패: " + ex.getMessage(), ex);
            }
        }

        public HttpResult delete(String path, Map<String, String> headers) {
            return execute("DELETE", path, null, null, headers);
        }

        public HttpResult patchJson(String path, Object payload, Map<String, String> headers) {
            try {
                byte[] bytes = MAPPER.writeValueAsString(payload != null ? payload : new LinkedHashMap<>())
                        .getBytes(StandardCharsets.UTF_8);
                return execute("PATCH", path, "application/json; charset=UTF-8", bytes, headers);
            } catch (Exception ex) {
                throw new IllegalStateException("JSON 요청 직렬화 실패: " + ex.getMessage(), ex);
            }
        }

        private HttpResult execute(String method, String path, String contentType, byte[] bodyBytes, Map<String, String> extraHeaders) {
            HttpURLConnection conn = null;
            try {
                String cleanPath = (path != null && path.startsWith("/")) ? path : ("/" + (path == null ? "" : path));
                URL url = new URL(baseUrl + cleanPath);
                conn = (HttpURLConnection) url.openConnection();
                if (conn instanceof HttpsURLConnection && trustSelfSigned) {
                    HttpsURLConnection https = (HttpsURLConnection) conn;
                    https.setSSLSocketFactory(TRUST_ALL_SOCKET_FACTORY);
                    https.setHostnameVerifier(TRUST_ALL_HOSTNAME);
                }
                conn.setInstanceFollowRedirects(false);
                conn.setConnectTimeout(connectTimeoutMs);
                conn.setReadTimeout(readTimeoutMs);
                setHttpMethod(conn, method);
                conn.setRequestProperty("Accept", "application/json, text/xml, application/xml, text/html, */*");

                String cookieHeader = buildCookieHeader();
                if (!cookieHeader.isEmpty()) {
                    conn.setRequestProperty("Cookie", cookieHeader);
                }
                if (extraHeaders != null) {
                    for (Map.Entry<String, String> entry : extraHeaders.entrySet()) {
                        if (entry.getKey() != null && entry.getValue() != null) {
                            conn.setRequestProperty(entry.getKey(), entry.getValue());
                        }
                    }
                }
                if (bodyBytes != null) {
                    conn.setDoOutput(true);
                    if (contentType != null) {
                        conn.setRequestProperty("Content-Type", contentType);
                    }
                    conn.setRequestProperty("Content-Length", Integer.toString(bodyBytes.length));
                    try (OutputStream os = conn.getOutputStream()) {
                        os.write(bodyBytes);
                    }
                }

                int code = conn.getResponseCode();
                captureCookies(conn.getHeaderFields());

                InputStream is = (code >= 400) ? conn.getErrorStream() : conn.getInputStream();
                if (is == null) is = conn.getInputStream();
                String respBody = readUtf8(is);
                return new HttpResult(code, respBody);
            } catch (IllegalArgumentException | IllegalStateException ex) {
                throw ex;
            } catch (Exception ex) {
                throw new IllegalStateException("외부 연동 HTTP 호출 실패 (" + path + "): " + ex.getMessage(), ex);
            } finally {
                if (conn != null) conn.disconnect();
            }
        }

        private static void setHttpMethod(HttpURLConnection conn, String method) throws Exception {
            if (!"PATCH".equalsIgnoreCase(method)) {
                conn.setRequestMethod(method);
                return;
            }
            try {
                conn.setRequestMethod("PATCH");
            } catch (java.net.ProtocolException ex) {
                // Java 8 HttpURLConnection rejects PATCH in setRequestMethod; override internal method field.
                Object target = conn;
                Class<?> cls = conn.getClass();
                try {
                    java.lang.reflect.Field del = cls.getDeclaredField("delegate");
                    del.setAccessible(true);
                    Object inner = del.get(conn);
                    if (inner != null) {
                        target = inner;
                    }
                } catch (NoSuchFieldException ignored) {
                }
                Class<?> cur = target.getClass();
                while (cur != null) {
                    try {
                        java.lang.reflect.Field f = cur.getDeclaredField("method");
                        f.setAccessible(true);
                        f.set(target, "PATCH");
                        return;
                    } catch (NoSuchFieldException ignored) {
                        cur = cur.getSuperclass();
                    }
                }
                throw ex;
            }
        }

        private void captureCookies(Map<String, List<String>> headers) {
            if (headers == null) return;
            for (Map.Entry<String, List<String>> entry : headers.entrySet()) {
                if (entry.getKey() == null || !"Set-Cookie".equalsIgnoreCase(entry.getKey())) continue;
                if (entry.getValue() == null) continue;
                for (String rawCookie : entry.getValue()) {
                    if (rawCookie == null) continue;
                    String semi = rawCookie.split(";", 2)[0].trim();
                    int eq = semi.indexOf('=');
                    if (eq > 0) {
                        String name = semi.substring(0, eq).trim();
                        String val = semi.substring(eq + 1).trim();
                        if (val.isEmpty()) {
                            cookies.remove(name);
                        } else {
                            cookies.put(name, val);
                        }
                    }
                }
            }
        }

        private String buildCookieHeader() {
            if (cookies.isEmpty()) return "";
            StringBuilder sb = new StringBuilder();
            boolean first = true;
            for (Map.Entry<String, String> entry : cookies.entrySet()) {
                if (!first) sb.append("; ");
                first = false;
                sb.append(entry.getKey()).append('=').append(entry.getValue());
            }
            return sb.toString();
        }

        private static String readUtf8(InputStream is) throws Exception {
            if (is == null) return "";
            try (InputStream in = is; ByteArrayOutputStream out = new ByteArrayOutputStream()) {
                byte[] buf = new byte[4096];
                int n;
                while ((n = in.read(buf)) >= 0) {
                    out.write(buf, 0, n);
                }
                return new String(out.toByteArray(), StandardCharsets.UTF_8);
            }
        }
    }
}
