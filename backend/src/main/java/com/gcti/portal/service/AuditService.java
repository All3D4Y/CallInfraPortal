package com.gcti.portal.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.gcti.portal.dto.AuditDtos.AuditLogPageResponse;
import com.gcti.portal.dto.AuditDtos.AuditLogRowDto;
import com.gcti.portal.dto.CommonDtos.AuditEventDto;
import java.sql.Timestamp;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import javax.servlet.http.HttpServletRequest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

@Service
public class AuditService {

    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper = new ObjectMapper();

    public AuditService(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public String currentUsername() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth != null && auth.getPrincipal() != null) {
            String name = String.valueOf(auth.getPrincipal());
            if (!name.isEmpty() && !"anonymousUser".equals(name)) {
                return name;
            }
        }
        return "system";
    }

    public String currentClientIp() {
        try {
            ServletRequestAttributes attrs = (ServletRequestAttributes) RequestContextHolder.getRequestAttributes();
            if (attrs == null) return "";
            HttpServletRequest req = attrs.getRequest();
            String xff = req.getHeader("X-Forwarded-For");
            if (xff != null && !xff.trim().isEmpty()) {
                return xff.split(",")[0].trim();
            }
            String xri = req.getHeader("X-Real-IP");
            return xri != null && !xri.trim().isEmpty() ? xri.trim() : safe(req.getRemoteAddr());
        } catch (Exception ex) {
            return "";
        }
    }

    public void recordSimple(String action, String target, String objectType, String objectName,
                             String customer, String folderPath, String detail) {
        recordWithOperator(currentUsername(), action, target, objectType, objectName, customer, folderPath, detail, null);
    }

    public void recordWithOperator(String operator, String action, String target, String objectType, String objectName,
                                   String customer, String folderPath, String detail, Map<String, Object> extraMeta) {
        try {
            Map<String, Object> meta = new LinkedHashMap<>();
            if (extraMeta != null) meta.putAll(extraMeta);
            String ip = currentClientIp();
            if (!ip.isEmpty()) meta.putIfAbsent("clientIp", ip);
            String metaJson = mapper.writeValueAsString(meta);

            jdbc.update(
                "INSERT INTO audit_logs (operator_username, action, target, object_type, object_name, customer, folder_path, detail, metadata) "
                + "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb)",
                safeOr(operator, "system"),
                safeOr(action, "INFO").toUpperCase(),
                safeOr(target, "Portal"),
                safe(objectType),
                safe(objectName),
                safe(customer),
                safe(folderPath),
                safe(detail),
                metaJson);
        } catch (Exception ignored) {
        }
    }

    public void recordEvents(List<AuditEventDto> events) {
        if (events == null || events.isEmpty()) return;
        String op = currentUsername();
        for (AuditEventDto e : events) {
            if (e == null) continue;
            Map<String, Object> meta = new LinkedHashMap<>();
            if (notEmpty(e.empId)) meta.put("empId", e.empId);
            if (notEmpty(e.firstName)) meta.put("firstName", e.firstName);
            if (notEmpty(e.lastName)) meta.put("lastName", e.lastName);
            if (notEmpty(e.isAgent)) meta.put("isAgent", e.isAgent);
            if (e.linkedLogins != null && !e.linkedLogins.isEmpty()) meta.put("linkedLogins", e.linkedLogins);
            if (e.unlinkedLogins != null && !e.unlinkedLogins.isEmpty()) meta.put("unlinkedLogins", e.unlinkedLogins);
            if (notEmpty(e.operation)) meta.put("operation", e.operation);
            if (notEmpty(e.reason)) meta.put("reason", e.reason);

            String detail = notEmpty(e.detail) ? e.detail : (notEmpty(e.reason) ? ("사유=" + e.reason) : "");
            recordWithOperator(op, e.action, e.target, e.objectType, e.name, e.customer, e.path, detail, meta);
        }
    }

    public AuditLogPageResponse queryLogs(
            String operator,
            String action,
            String target,
            String customer,
            String search,
            String fromDate,
            String toDate,
            int page,
            int size) {

        int safePage = Math.max(0, page);
        int safeSize = Math.min(Math.max(1, size), 500);

        StringBuilder where = new StringBuilder(" WHERE 1=1 ");
        List<Object> params = new ArrayList<>();

        if (notEmpty(operator)) {
            where.append(" AND LOWER(operator_username) = LOWER(?) ");
            params.add(operator.trim());
        }
        if (notEmpty(action) && !"ALL".equalsIgnoreCase(action)) {
            where.append(" AND UPPER(action) = UPPER(?) ");
            params.add(action.trim());
        }
        if (notEmpty(target) && !"ALL".equalsIgnoreCase(target)) {
            where.append(" AND LOWER(target) = LOWER(?) ");
            params.add(target.trim());
        }
        if (notEmpty(customer)) {
            where.append(" AND LOWER(customer) LIKE LOWER(?) ");
            params.add("%" + customer.trim() + "%");
        }
        if (notEmpty(fromDate)) {
            where.append(" AND created_at >= ?::timestamptz ");
            params.add(fromDate.trim() + " 00:00:00+09:00");
        }
        if (notEmpty(toDate)) {
            where.append(" AND created_at <= ?::timestamptz ");
            params.add(toDate.trim() + " 23:59:59+09:00");
        }
        if (notEmpty(search)) {
            String like = "%" + search.trim() + "%";
            where.append(" AND (LOWER(object_name) LIKE LOWER(?) OR LOWER(customer) LIKE LOWER(?) OR LOWER(detail) LIKE LOWER(?) OR LOWER(folder_path) LIKE LOWER(?) OR LOWER(operator_username) LIKE LOWER(?)) ");
            params.add(like);
            params.add(like);
            params.add(like);
            params.add(like);
            params.add(like);
        }

        Long total = jdbc.queryForObject("SELECT COUNT(*) FROM audit_logs" + where, Long.class, params.toArray());

        List<Object> rowParams = new ArrayList<>(params);
        rowParams.add(safeSize);
        rowParams.add(safePage * safeSize);

        SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd HH:mm:ss");
        List<AuditLogRowDto> rows = jdbc.query(
            "SELECT id, created_at, operator_username, action, target, object_type, object_name, customer, folder_path, detail, metadata::text AS meta "
            + "FROM audit_logs" + where + " ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?",
            (rs, rn) -> {
                AuditLogRowDto d = new AuditLogRowDto();
                d.id = rs.getLong("id");
                Timestamp ts = rs.getTimestamp("created_at");
                d.createdAt = ts != null ? sdf.format(ts) : "";
                d.operatorUsername = safe(rs.getString("operator_username"));
                d.action = safe(rs.getString("action"));
                d.target = safe(rs.getString("target"));
                d.objectType = safe(rs.getString("object_type"));
                d.objectName = safe(rs.getString("object_name"));
                d.customer = safe(rs.getString("customer"));
                d.folderPath = safe(rs.getString("folder_path"));
                d.detail = safe(rs.getString("detail"));
                d.metadata = parseMeta(rs.getString("meta"));
                return d;
            },
            rowParams.toArray());

        AuditLogPageResponse resp = new AuditLogPageResponse();
        resp.totalCount = total != null ? total : 0L;
        resp.page = safePage;
        resp.size = safeSize;
        resp.items = rows;
        return resp;
    }

    public String exportCsv(String operator, String action, String target, String customer, String search, String fromDate, String toDate) {
        AuditLogPageResponse page = queryLogs(operator, action, target, customer, search, fromDate, toDate, 0, 5000);
        StringBuilder sb = new StringBuilder();
        sb.append('\uFEFF');
        sb.append("ID,시각,작업자,액션,대상,객체유형,객체명,센터,경로,상세,메타데이터\n");
        for (AuditLogRowDto r : page.items) {
            sb.append(r.id).append(',')
              .append(csv(r.createdAt)).append(',')
              .append(csv(r.operatorUsername)).append(',')
              .append(csv(r.action)).append(',')
              .append(csv(r.target)).append(',')
              .append(csv(r.objectType)).append(',')
              .append(csv(r.objectName)).append(',')
              .append(csv(r.customer)).append(',')
              .append(csv(r.folderPath)).append(',')
              .append(csv(r.detail)).append(',')
              .append(csv(String.valueOf(r.metadata))).append('\n');
        }
        return sb.toString();
    }

    private Map<String, Object> parseMeta(String json) {
        if (json == null || json.trim().isEmpty()) return new LinkedHashMap<>();
        try {
            return mapper.readValue(json, new TypeReference<Map<String, Object>>() {});
        } catch (Exception ex) {
            return new LinkedHashMap<>();
        }
    }

    private static String csv(String s) {
        String v = s == null ? "" : s;
        return "\"" + v.replace("\"", "\"\"") + "\"";
    }

    private static boolean notEmpty(String s) { return s != null && !s.trim().isEmpty(); }
    private static String safe(String s) { return s == null ? "" : s; }
    private static String safeOr(String s, String def) { return notEmpty(s) ? s.trim() : def; }
}
