package com.gcti.portal.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.gcti.portal.dto.AuthDtos.UserInfoDto;
import com.gcti.portal.dto.DialPlanDtos.CustomerDto;
import com.gcti.portal.dto.TempPermissionDtos.ApproveTempPermissionRequest;
import com.gcti.portal.dto.TempPermissionDtos.CreateTempPermissionRequest;
import com.gcti.portal.dto.TempPermissionDtos.DirectGrantTempPermissionRequest;
import com.gcti.portal.dto.TempPermissionDtos.ModifyTempGrantDurationRequest;
import com.gcti.portal.dto.TempPermissionDtos.MyTempPermissionStatusResponse;
import com.gcti.portal.dto.TempPermissionDtos.PendingCountResponse;
import com.gcti.portal.dto.TempPermissionDtos.TempGrantUserOptionDto;
import com.gcti.portal.dto.TempPermissionDtos.TempPermissionAdminListResponse;
import com.gcti.portal.dto.TempPermissionDtos.TempPermissionRequestDto;
import com.gcti.portal.psdk.CustomerCatalogService;
import com.gcti.portal.psdk.CustomerCatalogService.CustomerRecord;
import com.gcti.portal.service.AuthService.UserScope;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class TempPermissionService {

    private static final String PRESETS_SETTING_KEY = "temp_perm.duration_presets";
    private static final List<Integer> DEFAULT_PRESETS = Arrays.asList(10, 30, 120);
    private static final List<String> FIXED_ALLOWED_FIELDS = Arrays.asList("firstName", "userName");
    private static final String SELECT_COLS =
            "SELECT id, requester_user, requester_name, customer_name, allowed_fields::text AS allowed_fields_json, "
            + "reason, requested_minutes, status, reviewed_by, review_note, granted_minutes, "
            + "granted_at, expires_at, revoked_at, created_at, updated_at, "
            + "CASE WHEN status = 'ACTIVE' AND expires_at IS NOT NULL "
            + "THEN GREATEST(0, EXTRACT(EPOCH FROM (expires_at - NOW()))::BIGINT) ELSE 0 END AS remaining_seconds "
            + "FROM person_edit_requests ";

    private final JdbcTemplate jdbc;
    private final AuthService authService;
    private final RbacAndPrefsService rbacService;
    private final CustomerCatalogService customerCatalog;
    private final AuditService auditService;
    private final ObjectMapper mapper = new ObjectMapper();

    public TempPermissionService(
            JdbcTemplate jdbc,
            AuthService authService,
            RbacAndPrefsService rbacService,
            CustomerCatalogService customerCatalog,
            AuditService auditService) {
        this.jdbc = jdbc;
        this.authService = authService;
        this.rbacService = rbacService;
        this.customerCatalog = customerCatalog;
        this.auditService = auditService;
    }

    public List<Integer> getDurationPresets() {
        List<String> rows = jdbc.query(
                "SELECT setting_value::text FROM portal_settings WHERE setting_key = ?",
                (rs, rn) -> rs.getString(1), PRESETS_SETTING_KEY);
        if (rows.isEmpty()) return new ArrayList<>(DEFAULT_PRESETS);
        try {
            List<Integer> raw = mapper.readValue(rows.get(0), new TypeReference<List<Integer>>() {});
            List<Integer> clean = sanitizePresets(raw);
            return clean.isEmpty() ? new ArrayList<>(DEFAULT_PRESETS) : clean;
        } catch (Exception ex) {
            return new ArrayList<>(DEFAULT_PRESETS);
        }
    }

    @Transactional
    public List<Integer> updateDurationPresets(List<Integer> incoming) {
        List<Integer> clean = sanitizePresets(incoming);
        if (clean.isEmpty()) {
            throw new IllegalArgumentException("최소 1개 이상의 유효한 시간(1~1440분)을 설정하세요.");
        }
        try {
            String json = mapper.writeValueAsString(clean);
            String op = auditService.currentUsername();
            jdbc.update(
                    "INSERT INTO portal_settings (setting_key, setting_value, updated_by, updated_at) "
                    + "VALUES (?, ?::jsonb, ?, NOW()) "
                    + "ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value, updated_by = EXCLUDED.updated_by, updated_at = NOW()",
                    PRESETS_SETTING_KEY, json, op);
            auditService.recordSimple("UPDATE", "Portal", "TempPermPreset", PRESETS_SETTING_KEY, "", "",
                    "임시 권한 부여 시간 프리셋 변경: " + formatMinutesList(clean));
            return clean;
        } catch (Exception ex) {
            throw new IllegalStateException("임시 권한 시간 프리셋 저장 실패: " + ex.getMessage(), ex);
        }
    }

    @Transactional
    public void expireElapsedGrants() {
        jdbc.update(
                "UPDATE person_edit_requests SET status = 'EXPIRED', updated_at = NOW() "
                + "WHERE status = 'ACTIVE' AND expires_at IS NOT NULL AND expires_at <= NOW()");
    }

    @Transactional
    public TempPermissionRequestDto findActiveGrant(String username, String customerName) {
        if (isBlank(username) || isBlank(customerName)) return null;
        expireElapsedGrants();
        List<TempPermissionRequestDto> hits = jdbc.query(
                SELECT_COLS
                + "WHERE LOWER(requester_user) = LOWER(?) AND LOWER(customer_name) = LOWER(?) "
                + "AND status = 'ACTIVE' AND expires_at > NOW() "
                + "ORDER BY expires_at DESC LIMIT 1",
                this::mapRow,
                username.trim(), customerName.trim());
        return hits.isEmpty() ? null : hits.get(0);
    }

    @Transactional
    public MyTempPermissionStatusResponse getMyStatus(String username, String customerName) {
        expireElapsedGrants();
        String cname = customerName != null ? customerName.trim() : "";
        UserScope scope = authService.getUserScope(username);
        if (!cname.isEmpty() && !scope.canAccessCustomer(cname)) {
            throw new AccessDeniedException("해당 센터('" + cname + "')에 대한 접근 권한이 없습니다.");
        }

        boolean canManageAll = rbacService.hasPermission("person.manage");
        boolean canRequest = !canManageAll && rbacService.hasPermission("person.read");

        MyTempPermissionStatusResponse resp = new MyTempPermissionStatusResponse();
        resp.customerName = cname;
        resp.canManageAll = canManageAll;
        resp.canRequestTempEdit = canRequest;
        resp.durationPresets = getDurationPresets();

        if (!isBlank(username) && !cname.isEmpty()) {
            resp.activeGrant = findActiveGrant(username, cname);

            List<TempPermissionRequestDto> pending = jdbc.query(
                    SELECT_COLS
                    + "WHERE LOWER(requester_user) = LOWER(?) AND LOWER(customer_name) = LOWER(?) "
                    + "AND status = 'PENDING' ORDER BY created_at DESC LIMIT 1",
                    this::mapRow,
                    username.trim(), cname);
            resp.pendingRequest = pending.isEmpty() ? null : pending.get(0);

            resp.recentRequests = jdbc.query(
                    SELECT_COLS
                    + "WHERE LOWER(requester_user) = LOWER(?) AND LOWER(customer_name) = LOWER(?) "
                    + "ORDER BY created_at DESC LIMIT 8",
                    this::mapRow,
                    username.trim(), cname);
        }
        return resp;
    }

    @Transactional
    public TempPermissionRequestDto submitRequest(String username, CreateTempPermissionRequest req) {
        if (req == null || isBlank(req.customerName)) {
            throw new IllegalArgumentException("요청 대상 센터를 선택하세요.");
        }
        CustomerRecord cust = requireCustomer(req.customerName);
        UserScope scope = authService.getUserScope(username);
        if (!scope.canAccessCustomer(cust.name)) {
            throw new AccessDeniedException("본인 소속 센터('" + cust.name + "')에 대해서만 요청할 수 있습니다.");
        }
        if (rbacService.hasPermission("person.manage")) {
            throw new IllegalStateException("이미 전체 Person 관리 권한을 보유한 계정입니다.");
        }

        expireElapsedGrants();

        List<TempPermissionRequestDto> pending = jdbc.query(
                SELECT_COLS + "WHERE LOWER(requester_user) = LOWER(?) AND LOWER(customer_name) = LOWER(?) AND status = 'PENDING' LIMIT 1",
                this::mapRow, username.trim(), cust.name);
        if (!pending.isEmpty()) {
            throw new IllegalStateException("이미 승인 대기 중인 요청이 있습니다. (요청 #" + pending.get(0).id + ")");
        }

        TempPermissionRequestDto existingActive = findActiveGrant(username, cust.name);
        if (existingActive != null) {
            throw new IllegalStateException("현재 임시 수정 권한이 활성화되어 있습니다. (만료: " + existingActive.expiresAt + ")");
        }

        UserInfoDto userInfo = authService.getUserInfo(username);
        String reason = req.reason != null ? req.reason.trim() : "";
        if (reason.isEmpty()) {
            throw new IllegalArgumentException("요청 사유를 입력하세요.");
        }
        int reqMin = req.requestedMinutes != null ? clampMinutes(req.requestedMinutes) : 30;

        Long insertedId = jdbc.queryForObject(
                "INSERT INTO person_edit_requests (requester_user, requester_name, customer_name, allowed_fields, reason, requested_minutes, status) "
                + "VALUES (?, ?, ?, ?::jsonb, ?, ?, 'PENDING') RETURNING id",
                Long.class,
                userInfo.username,
                userInfo.displayName != null ? userInfo.displayName : userInfo.username,
                cust.name,
                toJson(FIXED_ALLOWED_FIELDS),
                reason,
                reqMin);

        auditService.recordSimple("REQUEST", "TempPerm", "PersonEdit", cust.name, cust.name, "",
                "Person 임시 수정 권한 요청 #" + insertedId + " (희망 " + formatMinuteLabel(reqMin) + ", 사유: " + reason + ")");
        return findById(insertedId != null ? insertedId : 0L);
    }

    @Transactional
    public TempPermissionRequestDto cancelOwnRequest(String username, long id) {
        expireElapsedGrants();
        TempPermissionRequestDto row = findById(id);
        if (row == null) throw new IllegalArgumentException("요청을 찾을 수 없습니다.");
        if (!row.requesterUsername.equalsIgnoreCase(username)) {
            throw new AccessDeniedException("본인이 요청한 건만 취소할 수 있습니다.");
        }
        if (!"PENDING".equals(row.status)) {
            throw new IllegalStateException("대기 중(PENDING) 상태의 요청만 취소할 수 있습니다.");
        }
        jdbc.update(
                "UPDATE person_edit_requests SET status = 'CANCELLED', updated_at = NOW() WHERE id = ?",
                id);
        auditService.recordSimple("CANCEL", "TempPerm", "PersonEdit", row.customerName, row.customerName, "",
                "본인 요청 #" + id + " 취소");
        return findById(id);
    }

    @Transactional
    public PendingCountResponse getPendingCount() {
        expireElapsedGrants();
        Integer pending = jdbc.queryForObject(
                "SELECT COUNT(*) FROM person_edit_requests WHERE status = 'PENDING'", Integer.class);
        Integer active = jdbc.queryForObject(
                "SELECT COUNT(*) FROM person_edit_requests WHERE status = 'ACTIVE' AND expires_at > NOW()", Integer.class);
        PendingCountResponse resp = new PendingCountResponse();
        resp.pendingCount = pending != null ? pending : 0;
        resp.activeCount = active != null ? active : 0;
        return resp;
    }

    @Transactional
    public TempPermissionAdminListResponse listAllForAdmin() {
        expireElapsedGrants();
        TempPermissionAdminListResponse resp = new TempPermissionAdminListResponse();
        resp.durationPresets = getDurationPresets();
        resp.items = jdbc.query(
                SELECT_COLS
                + "ORDER BY CASE status WHEN 'PENDING' THEN 0 WHEN 'ACTIVE' THEN 1 ELSE 2 END, "
                + "CASE WHEN status = 'PENDING' THEN created_at ELSE updated_at END DESC LIMIT 200",
                this::mapRow);

        for (TempPermissionRequestDto r : resp.items) {
            if ("PENDING".equals(r.status)) resp.pendingCount++;
            else if ("ACTIVE".equals(r.status) && r.remainingSeconds > 0) resp.activeCount++;
        }

        List<UserInfoDto> allUsers = authService.listUsers();
        for (UserInfoDto u : allUsers) {
            if (!u.isActive) continue;
            if ("ADMIN".equalsIgnoreCase(u.role)) continue;
            TempGrantUserOptionDto opt = new TempGrantUserOptionDto();
            opt.id = u.id != null ? u.id : 0L;
            opt.username = u.username;
            opt.displayName = u.displayName;
            opt.role = u.role;
            opt.affiliationMajorName = u.affiliationMajorName;
            opt.affiliationSubName = u.affiliationSubName;
            opt.centerScoped = u.centerScoped;
            opt.isActive = u.isActive;
            opt.assignedCustomers = u.assignedCustomers != null ? new ArrayList<>(u.assignedCustomers) : Collections.emptyList();
            opt.restrictToAssigned = u.restrictToAssigned;
            resp.users.add(opt);
        }

        for (CustomerDto c : customerCatalog.loadAllDtos()) {
            resp.customers.add(c.name);
        }
        return resp;
    }

    @Transactional
    public TempPermissionRequestDto approveRequest(String reviewer, long id, ApproveTempPermissionRequest req) {
        expireElapsedGrants();
        TempPermissionRequestDto row = findById(id);
        if (row == null) throw new IllegalArgumentException("요청을 찾을 수 없습니다.");
        if (!"PENDING".equals(row.status)) {
            throw new IllegalStateException("대기 중(PENDING) 상태의 요청만 승인할 수 있습니다. (현재: " + row.status + ")");
        }
        int minutes = req != null && req.durationMinutes != null
                ? clampMinutes(req.durationMinutes)
                : clampMinutes(row.requestedMinutes);
        String note = req != null && req.reviewNote != null ? req.reviewNote.trim() : "";

        // Supersede any existing active grant for the same user + center
        jdbc.update(
                "UPDATE person_edit_requests SET status = 'REVOKED', revoked_at = NOW(), reviewed_by = ?, "
                + "review_note = CASE WHEN review_note = '' THEN '새 승인으로 대체됨' ELSE review_note || ' (새 승인으로 대체됨)' END, "
                + "updated_at = NOW() "
                + "WHERE LOWER(requester_user) = LOWER(?) AND LOWER(customer_name) = LOWER(?) AND status = 'ACTIVE' AND id <> ?",
                reviewer, row.requesterUsername, row.customerName, id);

        jdbc.update(
                "UPDATE person_edit_requests SET status = 'ACTIVE', reviewed_by = ?, review_note = ?, "
                + "granted_minutes = ?, granted_at = NOW(), expires_at = NOW() + (? * INTERVAL '1 minute'), updated_at = NOW() "
                + "WHERE id = ?",
                reviewer, note, minutes, minutes, id);

        auditService.recordSimple("APPROVE", "TempPerm", "PersonEdit", row.requesterUsername, row.customerName, "",
                "임시 수정 권한 승인 #" + id + " (" + row.requesterUsername + ", " + formatMinuteLabel(minutes) + ", 허용: First/User Name)"
                        + (!note.isEmpty() ? " 메모: " + note : ""));
        return findById(id);
    }

    @Transactional
    public TempPermissionRequestDto rejectRequest(String reviewer, long id, String reviewNote) {
        expireElapsedGrants();
        TempPermissionRequestDto row = findById(id);
        if (row == null) throw new IllegalArgumentException("요청을 찾을 수 없습니다.");
        if (!"PENDING".equals(row.status)) {
            throw new IllegalStateException("대기 중(PENDING) 상태의 요청만 반려할 수 있습니다.");
        }
        String note = reviewNote != null ? reviewNote.trim() : "";
        jdbc.update(
                "UPDATE person_edit_requests SET status = 'REJECTED', reviewed_by = ?, review_note = ?, updated_at = NOW() WHERE id = ?",
                reviewer, note, id);

        auditService.recordSimple("REJECT", "TempPerm", "PersonEdit", row.requesterUsername, row.customerName, "",
                "임시 수정 권한 반려 #" + id + " (" + row.requesterUsername + ")" + (!note.isEmpty() ? " 사유: " + note : ""));
        return findById(id);
    }

    @Transactional
    public TempPermissionRequestDto modifyDuration(String reviewer, long id, ModifyTempGrantDurationRequest req) {
        expireElapsedGrants();
        TempPermissionRequestDto row = findById(id);
        if (row == null) throw new IllegalArgumentException("권한 내역을 찾을 수 없습니다.");
        if (!"ACTIVE".equals(row.status) && !"EXPIRED".equals(row.status)) {
            throw new IllegalStateException("활성(ACTIVE) 또는 최근 만료된 권한만 시간 수정이 가능합니다.");
        }
        if (req == null || req.durationMinutes == null) {
            throw new IllegalArgumentException("변경할 시간(분)을 입력하세요.");
        }
        int minutes = clampMinutes(req.durationMinutes);
        String mode = req.mode != null ? req.mode.trim().toUpperCase(Locale.ROOT) : "SET_FROM_NOW";
        String note = req.reviewNote != null ? req.reviewNote.trim() : "";

        if ("EXTEND".equals(mode) && "ACTIVE".equals(row.status)) {
            int newTotal = clampMinutes((row.grantedMinutes != null ? row.grantedMinutes : 0) + minutes);
            jdbc.update(
                    "UPDATE person_edit_requests SET status = 'ACTIVE', reviewed_by = ?, "
                    + "review_note = CASE WHEN ? <> '' THEN ? ELSE review_note END, "
                    + "granted_minutes = ?, expires_at = GREATEST(NOW(), expires_at) + (? * INTERVAL '1 minute'), "
                    + "updated_at = NOW() WHERE id = ?",
                    reviewer, note, note, newTotal, minutes, id);
            auditService.recordSimple("UPDATE", "TempPerm", "PersonEdit", row.requesterUsername, row.customerName, "",
                    "임시 수정 권한 #" + id + " 시간 연장 (+" + formatMinuteLabel(minutes) + ")");
        } else {
            jdbc.update(
                    "UPDATE person_edit_requests SET status = 'ACTIVE', reviewed_by = ?, "
                    + "review_note = CASE WHEN ? <> '' THEN ? ELSE review_note END, "
                    + "granted_minutes = ?, granted_at = NOW(), expires_at = NOW() + (? * INTERVAL '1 minute'), "
                    + "revoked_at = NULL, updated_at = NOW() WHERE id = ?",
                    reviewer, note, note, minutes, minutes, id);
            auditService.recordSimple("UPDATE", "TempPerm", "PersonEdit", row.requesterUsername, row.customerName, "",
                    "임시 수정 권한 #" + id + " 유효시간 재설정 (" + formatMinuteLabel(minutes) + ")");
        }
        return findById(id);
    }

    @Transactional
    public TempPermissionRequestDto revokeGrant(String reviewer, long id, String reviewNote) {
        expireElapsedGrants();
        TempPermissionRequestDto row = findById(id);
        if (row == null) throw new IllegalArgumentException("권한 내역을 찾을 수 없습니다.");
        if (!"ACTIVE".equals(row.status)) {
            throw new IllegalStateException("현재 활성(ACTIVE) 상태의 권한만 회수할 수 있습니다.");
        }
        String note = reviewNote != null && !reviewNote.trim().isEmpty() ? reviewNote.trim() : "관리자 즉시 회수";
        jdbc.update(
                "UPDATE person_edit_requests SET status = 'REVOKED', reviewed_by = ?, review_note = ?, revoked_at = NOW(), updated_at = NOW() WHERE id = ?",
                reviewer, note, id);
        auditService.recordSimple("REVOKE", "TempPerm", "PersonEdit", row.requesterUsername, row.customerName, "",
                "임시 수정 권한 즉시 회수 #" + id + " (" + row.requesterUsername + "): " + note);
        return findById(id);
    }

    @Transactional
    public TempPermissionRequestDto directGrant(String granter, DirectGrantTempPermissionRequest req) {
        if (req == null || isBlank(req.targetUsername) || isBlank(req.customerName)) {
            throw new IllegalArgumentException("대상 계정과 센터를 선택하세요.");
        }
        CustomerRecord cust = requireCustomer(req.customerName);
        UserInfoDto target = authService.getUserInfo(req.targetUsername.trim());
        if (!target.isActive) {
            throw new IllegalStateException("비활성화된 계정에는 권한을 부여할 수 없습니다.");
        }
        if ("ADMIN".equalsIgnoreCase(target.role)) {
            throw new IllegalArgumentException("ADMIN 계정은 이미 모든 수정 권한을 보유하고 있습니다.");
        }
        UserScope targetScope = authService.getUserScope(target.username);
        if (!targetScope.canAccessCustomer(cust.name)) {
            throw new IllegalArgumentException("대상 계정('" + target.username + "')은 '" + cust.name + "' 센터에 소속되어 있지 않습니다.");
        }

        expireElapsedGrants();

        int minutes = req.durationMinutes != null ? clampMinutes(req.durationMinutes) : 30;
        String reason = req.reason != null && !req.reason.trim().isEmpty()
                ? req.reason.trim()
                : "관리자 직접 임시 권한 부여";

        // Supersede any existing PENDING or ACTIVE rows for that user+center
        jdbc.update(
                "UPDATE person_edit_requests SET status = 'REVOKED', revoked_at = NOW(), reviewed_by = ?, "
                + "review_note = '직접 권한 부여로 대체됨', updated_at = NOW() "
                + "WHERE LOWER(requester_user) = LOWER(?) AND LOWER(customer_name) = LOWER(?) AND status IN ('PENDING', 'ACTIVE')",
                granter, target.username, cust.name);

        Long id = jdbc.queryForObject(
                "INSERT INTO person_edit_requests (requester_user, requester_name, customer_name, allowed_fields, reason, requested_minutes, status, reviewed_by, review_note, granted_minutes, granted_at, expires_at) "
                + "VALUES (?, ?, ?, ?::jsonb, ?, ?, 'ACTIVE', ?, ?, ?, NOW(), NOW() + (? * INTERVAL '1 minute')) RETURNING id",
                Long.class,
                target.username,
                target.displayName != null ? target.displayName : target.username,
                cust.name,
                toJson(FIXED_ALLOWED_FIELDS),
                reason,
                minutes,
                granter,
                "직접 부여",
                minutes,
                minutes);

        auditService.recordSimple("GRANT", "TempPerm", "PersonEdit", target.username, cust.name, "",
                "직접 임시 수정 권한 부여 #" + id + " (" + target.username + ", " + formatMinuteLabel(minutes) + ", 허용: First/User Name): " + reason);
        return findById(id != null ? id : 0L);
    }

    private TempPermissionRequestDto findById(long id) {
        List<TempPermissionRequestDto> list = jdbc.query(
                SELECT_COLS + "WHERE id = ?",
                this::mapRow, id);
        return list.isEmpty() ? null : list.get(0);
    }

    private CustomerRecord requireCustomer(String customerName) {
        CustomerRecord cust = customerCatalog.findByName(customerName);
        if (cust == null) {
            throw new IllegalArgumentException("센터 '" + customerName + "'를 찾을 수 없습니다.");
        }
        return cust;
    }

    private TempPermissionRequestDto mapRow(ResultSet rs, int rn) throws SQLException {
        SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd HH:mm:ss");
        TempPermissionRequestDto d = new TempPermissionRequestDto();
        d.id = rs.getLong("id");
        d.requesterUsername = safe(rs.getString("requester_user"));
        d.requesterDisplayName = safe(rs.getString("requester_name"));
        d.customerName = safe(rs.getString("customer_name"));
        d.allowedFields = parseStringList(rs.getString("allowed_fields_json"));
        if (d.allowedFields.isEmpty()) d.allowedFields = new ArrayList<>(FIXED_ALLOWED_FIELDS);
        d.reason = safe(rs.getString("reason"));
        d.requestedMinutes = rs.getInt("requested_minutes");
        d.status = safe(rs.getString("status"));
        d.reviewedBy = safe(rs.getString("reviewed_by"));
        d.reviewNote = safe(rs.getString("review_note"));
        int gm = rs.getInt("granted_minutes");
        d.grantedMinutes = rs.wasNull() ? null : gm;
        d.grantedAt = fmt(sdf, rs.getTimestamp("granted_at"));
        d.expiresAt = fmt(sdf, rs.getTimestamp("expires_at"));
        d.remainingSeconds = Math.max(0L, rs.getLong("remaining_seconds"));
        d.revokedAt = fmt(sdf, rs.getTimestamp("revoked_at"));
        d.createdAt = fmt(sdf, rs.getTimestamp("created_at"));
        d.updatedAt = fmt(sdf, rs.getTimestamp("updated_at"));
        return d;
    }

    private List<String> parseStringList(String json) {
        if (isBlank(json)) return new ArrayList<>();
        try {
            List<String> list = mapper.readValue(json, new TypeReference<List<String>>() {});
            return list != null ? list : new ArrayList<>();
        } catch (Exception ex) {
            return new ArrayList<>();
        }
    }

    private String toJson(Object obj) {
        try {
            return mapper.writeValueAsString(obj);
        } catch (Exception ex) {
            return "[]";
        }
    }

    private static List<Integer> sanitizePresets(List<Integer> raw) {
        if (raw == null || raw.isEmpty()) return new ArrayList<>();
        Set<Integer> uniq = new LinkedHashSet<>();
        for (Integer v : raw) {
            if (v != null && v >= 1 && v <= 1440) uniq.add(v);
        }
        List<Integer> sorted = new ArrayList<>(uniq);
        Collections.sort(sorted);
        if (sorted.size() > 10) sorted = sorted.subList(0, 10);
        return sorted;
    }

    private static int clampMinutes(int minutes) {
        if (minutes < 1) return 1;
        if (minutes > 1440) return 1440;
        return minutes;
    }

    private static String formatMinuteLabel(int m) {
        if (m >= 60 && m % 60 == 0) return (m / 60) + "시간";
        return m + "분";
    }

    private static String formatMinutesList(List<Integer> list) {
        List<String> out = new ArrayList<>();
        for (Integer m : list) out.add(formatMinuteLabel(m));
        return String.join(", ", out);
    }

    private static String fmt(SimpleDateFormat sdf, Timestamp ts) {
        return ts != null ? sdf.format(ts) : "";
    }

    private static String safe(String s) { return s == null ? "" : s; }
    private static boolean isBlank(String s) { return s == null || s.trim().isEmpty(); }
}
