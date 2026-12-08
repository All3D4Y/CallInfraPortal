package com.gcti.portal.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.gcti.portal.config.PortalProperties;
import com.gcti.portal.dto.CenterDtos.CenterRequest;
import com.gcti.portal.dto.CenterDtos.CmCenterCreateResponse;
import com.gcti.portal.dto.CenterDtos.CmCenterDeleteResponse;
import com.gcti.portal.dto.DialPlanDtos.CreateCenterPopupRequest;
import com.gcti.portal.dto.DialPlanDtos.CreateCenterPopupResponse;
import com.gcti.portal.dto.DialPlanDtos.CustomerDto;
import com.gcti.portal.dto.DialPlanDtos.DeleteCenterResponse;
import com.gcti.portal.dto.DialPlanDtos.DialPlanBackupMetaDto;
import com.gcti.portal.dto.DialPlanDtos.DialPlanBackupPreviewResponse;
import com.gcti.portal.dto.DialPlanDtos.DialPlanCenterDiffDto;
import com.gcti.portal.dto.DialPlanDtos.DialPlanCenterDto;
import com.gcti.portal.dto.DialPlanDtos.DialPlanDatabaseDto;
import com.gcti.portal.dto.DialPlanDtos.DialPlanLineDto;
import com.gcti.portal.dto.DialPlanDtos.DvgPromptRowDto;
import com.gcti.portal.dto.DialPlanDtos.EmptyNumberReportDto;
import com.gcti.portal.dto.DialPlanDtos.EntityMasterRowDto;
import com.gcti.portal.dto.DialPlanDtos.GpaBoardRowDto;
import com.gcti.portal.dto.DialPlanDtos.IpIvrChannelRowDto;
import com.gcti.portal.dto.DialPlanDtos.MdfBlockRowDto;
import com.gcti.portal.dto.DialPlanDtos.OxePresetDto;
import com.gcti.portal.dto.DialPlanDtos.PbxHardwareRowDto;
import com.gcti.portal.dto.DialPlanDtos.PriTrunkRowDto;
import com.gcti.portal.psdk.CmCatalogSnapshotLoader;
import com.gcti.portal.psdk.CustomerCatalogService;
import java.sql.PreparedStatement;
import java.sql.Statement;
import java.sql.Timestamp;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.jdbc.support.KeyHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class DialPlanService {

    private static final Pattern RX_DIGITS = Pattern.compile("\\d+");
    private static final Pattern RX_6XX = Pattern.compile("\\b(6\\d{2})\\d{2}\\b");
    private static final Pattern RX_RANGE5 = Pattern.compile("(\\d{5})\\s*[~\\-]\\s*(\\d{5})");
    private static final Pattern RX_NUM5 = Pattern.compile("\\b(\\d{5})\\b");

    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper = new ObjectMapper();
    private final CustomerCatalogService customerCatalog;
    private final CenterProvisionService centerService;
    private final CmCatalogSnapshotLoader catalogLoader;
    private final AuditService auditService;
    private final PortalProperties portalProps;

    public DialPlanService(
            JdbcTemplate jdbc,
            CustomerCatalogService customerCatalog,
            CenterProvisionService centerService,
            CmCatalogSnapshotLoader catalogLoader,
            AuditService auditService,
            PortalProperties portalProps) {
        this.jdbc = jdbc;
        this.customerCatalog = customerCatalog;
        this.centerService = centerService;
        this.catalogLoader = catalogLoader;
        this.auditService = auditService;
        this.portalProps = portalProps;
    }

    public DialPlanDatabaseDto loadDatabase() {
        DialPlanDatabaseDto db = new DialPlanDatabaseDto();
        db.version = "1.2.0";

        Map<Long, List<DialPlanLineDto>> linesByCenterId = new HashMap<>();
        jdbc.query(
            "SELECT center_id, sub_task, main_number, carrier, owner_name, incoming_number, inbound_rsi, "
            + "ivr_pds_channel, ivr_fw_pilot, agent_transfer_rsi, agent_pilot, agent_queue, agent_pg, "
            + "phone_ext, login_id, call_type, entity_no, trunk_group_no, test_ivr_dn, note, "
            + "legacy_ivr_rsi, legacy_ivr_pilot, legacy_ivr_queue, legacy_ivr_pg, legacy_rsi_note "
            + "FROM dialplan_lines ORDER BY center_id, line_order, id",
            rs -> {
                long cid = rs.getLong("center_id");
                DialPlanLineDto ln = new DialPlanLineDto();
                ln.subTask = safe(rs.getString("sub_task"));
                ln.mainNumber = safe(rs.getString("main_number"));
                ln.carrier = safe(rs.getString("carrier"));
                ln.ownerName = safe(rs.getString("owner_name"));
                ln.incomingNumber = safe(rs.getString("incoming_number"));
                ln.inboundRsi = safe(rs.getString("inbound_rsi"));
                ln.ivrPdsChannel = safe(rs.getString("ivr_pds_channel"));
                ln.ivrFwPilot = safe(rs.getString("ivr_fw_pilot"));
                ln.agentTransferRsi = safe(rs.getString("agent_transfer_rsi"));
                ln.agentPilot = safe(rs.getString("agent_pilot"));
                ln.agentQueue = safe(rs.getString("agent_queue"));
                ln.agentPg = safe(rs.getString("agent_pg"));
                ln.phoneExt = safe(rs.getString("phone_ext"));
                ln.loginId = safe(rs.getString("login_id"));
                ln.callType = safe(rs.getString("call_type"));
                ln.entityNo = safe(rs.getString("entity_no"));
                ln.trunkGroupNo = safe(rs.getString("trunk_group_no"));
                ln.testIvrDn = safe(rs.getString("test_ivr_dn"));
                ln.note = safe(rs.getString("note"));
                ln.legacyIvrRsi = safe(rs.getString("legacy_ivr_rsi"));
                ln.legacyIvrPilot = safe(rs.getString("legacy_ivr_pilot"));
                ln.legacyIvrQueue = safe(rs.getString("legacy_ivr_queue"));
                ln.legacyIvrPg = safe(rs.getString("legacy_ivr_pg"));
                ln.legacyRsiNote = safe(rs.getString("legacy_rsi_note"));
                linesByCenterId.computeIfAbsent(cid, k -> new ArrayList<>()).add(ln);
            });

        SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd HH:mm:ss");
        db.centers = jdbc.query(
            "SELECT id, center_key, status, location, project, cm_customer_name, source_sheet, "
            + "use_vqueue, use_ivr, ap_url, profile_ext, profile_login, closed_at, notes, updated_by, updated_at "
            + "FROM dialplan_centers ORDER BY sort_order, id",
            (rs, rn) -> {
                long id = rs.getLong("id");
                DialPlanCenterDto c = new DialPlanCenterDto();
                c.id = safe(rs.getString("center_key"));
                c.status = normalizeStatus(rs.getString("status"));
                c.location = safe(rs.getString("location"));
                c.project = safe(rs.getString("project"));
                c.cmCustomerName = safe(rs.getString("cm_customer_name"));
                c.sourceSheet = safe(rs.getString("source_sheet"));
                c.useVQueue = rs.getBoolean("use_vqueue");
                c.useIvr = rs.getBoolean("use_ivr");
                c.apUrl = safe(rs.getString("ap_url"));
                c.profileExt = safe(rs.getString("profile_ext"));
                c.profileLogin = safe(rs.getString("profile_login"));
                c.closedAt = safe(rs.getString("closed_at"));
                c.notes = safe(rs.getString("notes"));
                c.updatedBy = safe(rs.getString("updated_by"));
                Timestamp ts = rs.getTimestamp("updated_at");
                c.updatedAt = ts != null ? sdf.format(ts) : "";
                c.lines = linesByCenterId.getOrDefault(id, new ArrayList<>());
                return c;
            });

        db.priTrunks = jdbc.query(
            "SELECT board_slot, logical, tg_new, status, center_name, trunk_group_name, did_range, "
            + "carrier, did_dod, subscriber_no, relay_no, opened_date, note FROM dialplan_pri_trunks ORDER BY sort_order, id",
            (rs, rn) -> {
                PriTrunkRowDto r = new PriTrunkRowDto();
                r.boardSlot = safe(rs.getString("board_slot"));
                r.logical = safe(rs.getString("logical"));
                r.tgNew = safe(rs.getString("tg_new"));
                r.status = safe(rs.getString("status"));
                r.centerName = safe(rs.getString("center_name"));
                r.trunkGroupName = safe(rs.getString("trunk_group_name"));
                r.didRange = safe(rs.getString("did_range"));
                r.carrier = safe(rs.getString("carrier"));
                r.didDod = safe(rs.getString("did_dod"));
                r.subscriberNo = safe(rs.getString("subscriber_no"));
                r.relayNo = safe(rs.getString("relay_no"));
                r.openedDate = safe(rs.getString("opened_date"));
                r.note = safe(rs.getString("note"));
                return r;
            });

        db.entities = jdbc.query(
            "SELECT entity_no, entity_name, disc_num, note FROM dialplan_entities ORDER BY sort_order, id",
            (rs, rn) -> {
                EntityMasterRowDto r = new EntityMasterRowDto();
                r.entityNo = safe(rs.getString("entity_no"));
                r.entityName = safe(rs.getString("entity_name"));
                r.discNum = safe(rs.getString("disc_num"));
                r.note = safe(rs.getString("note"));
                return r;
            });

        db.ipIvrChannels = jdbc.query(
            "SELECT device_name, ivr_dn, channel_count, center_name, note FROM dialplan_ip_ivr_channels ORDER BY sort_order, id",
            (rs, rn) -> {
                IpIvrChannelRowDto r = new IpIvrChannelRowDto();
                r.deviceName = safe(rs.getString("device_name"));
                r.ivrDn = safe(rs.getString("ivr_dn"));
                r.channelCount = safe(rs.getString("channel_count"));
                r.centerName = safe(rs.getString("center_name"));
                r.note = safe(rs.getString("note"));
                return r;
            });

        db.gpaBoards = jdbc.query(
            "SELECT board_location, remaining_time, note FROM dialplan_gpa_boards ORDER BY sort_order, id",
            (rs, rn) -> {
                GpaBoardRowDto r = new GpaBoardRowDto();
                r.boardLocation = safe(rs.getString("board_location"));
                r.remainingTime = safe(rs.getString("remaining_time"));
                r.note = safe(rs.getString("note"));
                return r;
            });

        db.dvgPrompts = jdbc.query(
            "SELECT band, category, sub_category, content, dvg_no, duration_sec, board, note FROM dialplan_dvg_prompts ORDER BY sort_order, id",
            (rs, rn) -> {
                DvgPromptRowDto r = new DvgPromptRowDto();
                r.band = safe(rs.getString("band"));
                r.category = safe(rs.getString("category"));
                r.subCategory = safe(rs.getString("sub_category"));
                r.content = safe(rs.getString("content"));
                r.dvgNo = safe(rs.getString("dvg_no"));
                r.durationSec = safe(rs.getString("duration_sec"));
                r.board = safe(rs.getString("board"));
                r.note = safe(rs.getString("note"));
                return r;
            });

        db.pbxHardware = jdbc.query(
            "SELECT pbx_set, board_slot, board_name, ip_address, mac_address, note FROM dialplan_pbx_hardware ORDER BY sort_order, id",
            (rs, rn) -> {
                PbxHardwareRowDto r = new PbxHardwareRowDto();
                r.pbxSet = safe(rs.getString("pbx_set"));
                r.boardSlot = safe(rs.getString("board_slot"));
                r.boardName = safe(rs.getString("board_name"));
                r.ipAddress = safe(rs.getString("ip_address"));
                r.macAddress = safe(rs.getString("mac_address"));
                r.note = safe(rs.getString("note"));
                return r;
            });

        db.mdfBlocks = jdbc.query(
            "SELECT section, row_index, cells::text AS cells_json FROM dialplan_mdf_blocks ORDER BY sort_order, id",
            (rs, rn) -> {
                MdfBlockRowDto r = new MdfBlockRowDto();
                r.section = safe(rs.getString("section"));
                r.rowIndex = rs.getInt("row_index");
                r.cells = parseStringList(rs.getString("cells_json"));
                return r;
            });

        db.updatedAt = new SimpleDateFormat("yyyy-MM-dd HH:mm:ss").format(new Date());
        return db;
    }

    @Transactional
    public DialPlanDatabaseDto saveDatabase(DialPlanDatabaseDto db, String reason, boolean recordAudit) {
        if (db == null) db = new DialPlanDatabaseDto();
        createBackupInternal(reason != null ? reason : "SAVE");
        replaceDatabaseContents(db, auditService.currentUsername());
        syncAllLinkedCentersToCustomers(db);

        if (recordAudit) {
            auditService.recordSimple("UPDATE", "DialPlan", "Database", "dialplan_db",
                    "", "", String.format(Locale.ROOT, "선번장 일괄 저장 (센터 %d, PRI %d, Entity %d, IVR %d, DVG %d)",
                            sizeOf(db.centers), sizeOf(db.priTrunks), sizeOf(db.entities), sizeOf(db.ipIvrChannels), sizeOf(db.dvgPrompts)));
        }
        return loadDatabase();
    }

    @Transactional
    public void replaceDatabaseWithoutBackup(DialPlanDatabaseDto db, String operator) {
        replaceDatabaseContents(db, operator);
    }

    private void replaceDatabaseContents(DialPlanDatabaseDto db, String operator) {
        jdbc.update("DELETE FROM dialplan_centers");
        jdbc.update("DELETE FROM dialplan_pri_trunks");
        jdbc.update("DELETE FROM dialplan_entities");
        jdbc.update("DELETE FROM dialplan_ip_ivr_channels");
        jdbc.update("DELETE FROM dialplan_gpa_boards");
        jdbc.update("DELETE FROM dialplan_dvg_prompts");
        jdbc.update("DELETE FROM dialplan_pbx_hardware");
        jdbc.update("DELETE FROM dialplan_mdf_blocks");

        if (db.centers != null) {
            List<DialPlanCenterDto> existing = new ArrayList<>();
            int sort = 0;
            for (DialPlanCenterDto c : db.centers) {
                if (c == null) continue;
                if (c.id == null || c.id.trim().isEmpty()) {
                    c.id = buildCenterId(c.project, existing);
                }
                existing.add(c);
                insertCenterWithLines(c, sort++, operator);
            }
        }

        if (db.priTrunks != null && !db.priTrunks.isEmpty()) {
            List<Object[]> args = new ArrayList<>();
            int i = 0;
            for (PriTrunkRowDto p : db.priTrunks) {
                if (p == null) continue;
                args.add(new Object[]{ i++, safe(p.boardSlot), safe(p.logical), safe(p.tgNew), safe(p.status),
                        safe(p.centerName), safe(p.trunkGroupName), safe(p.didRange), safe(p.carrier),
                        safe(p.didDod), safe(p.subscriberNo), safe(p.relayNo), safe(p.openedDate), safe(p.note) });
            }
            jdbc.batchUpdate(
                "INSERT INTO dialplan_pri_trunks (sort_order, board_slot, logical, tg_new, status, center_name, "
                + "trunk_group_name, did_range, carrier, did_dod, subscriber_no, relay_no, opened_date, note) "
                + "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", args);
        }

        if (db.entities != null && !db.entities.isEmpty()) {
            List<Object[]> args = new ArrayList<>();
            int i = 0;
            for (EntityMasterRowDto e : db.entities) {
                if (e == null) continue;
                args.add(new Object[]{ i++, safe(e.entityNo), safe(e.entityName), safe(e.discNum), safe(e.note) });
            }
            jdbc.batchUpdate("INSERT INTO dialplan_entities (sort_order, entity_no, entity_name, disc_num, note) VALUES (?, ?, ?, ?, ?)", args);
        }

        if (db.ipIvrChannels != null && !db.ipIvrChannels.isEmpty()) {
            List<Object[]> args = new ArrayList<>();
            int i = 0;
            for (IpIvrChannelRowDto ch : db.ipIvrChannels) {
                if (ch == null) continue;
                args.add(new Object[]{ i++, safe(ch.deviceName), safe(ch.ivrDn), safe(ch.channelCount), safe(ch.centerName), safe(ch.note) });
            }
            jdbc.batchUpdate("INSERT INTO dialplan_ip_ivr_channels (sort_order, device_name, ivr_dn, channel_count, center_name, note) VALUES (?, ?, ?, ?, ?, ?)", args);
        }

        if (db.gpaBoards != null && !db.gpaBoards.isEmpty()) {
            List<Object[]> args = new ArrayList<>();
            int i = 0;
            for (GpaBoardRowDto g : db.gpaBoards) {
                if (g == null) continue;
                args.add(new Object[]{ i++, safe(g.boardLocation), safe(g.remainingTime), safe(g.note) });
            }
            jdbc.batchUpdate("INSERT INTO dialplan_gpa_boards (sort_order, board_location, remaining_time, note) VALUES (?, ?, ?, ?)", args);
        }

        if (db.dvgPrompts != null && !db.dvgPrompts.isEmpty()) {
            List<Object[]> args = new ArrayList<>();
            int i = 0;
            for (DvgPromptRowDto d : db.dvgPrompts) {
                if (d == null) continue;
                args.add(new Object[]{ i++, safe(d.band), safe(d.category), safe(d.subCategory), safe(d.content),
                        safe(d.dvgNo), safe(d.durationSec), safe(d.board), safe(d.note) });
            }
            jdbc.batchUpdate(
                "INSERT INTO dialplan_dvg_prompts (sort_order, band, category, sub_category, content, dvg_no, duration_sec, board, note) "
                + "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", args);
        }

        if (db.pbxHardware != null && !db.pbxHardware.isEmpty()) {
            List<Object[]> args = new ArrayList<>();
            int i = 0;
            for (PbxHardwareRowDto hw : db.pbxHardware) {
                if (hw == null) continue;
                args.add(new Object[]{ i++, safe(hw.pbxSet), safe(hw.boardSlot), safe(hw.boardName), safe(hw.ipAddress), safe(hw.macAddress), safe(hw.note) });
            }
            jdbc.batchUpdate("INSERT INTO dialplan_pbx_hardware (sort_order, pbx_set, board_slot, board_name, ip_address, mac_address, note) VALUES (?, ?, ?, ?, ?, ?, ?)", args);
        }

        if (db.mdfBlocks != null && !db.mdfBlocks.isEmpty()) {
            List<Object[]> args = new ArrayList<>();
            int i = 0;
            for (MdfBlockRowDto m : db.mdfBlocks) {
                if (m == null) continue;
                args.add(new Object[]{ i++, safe(m.section), m.rowIndex, toJson(m.cells) });
            }
            jdbc.batchUpdate("INSERT INTO dialplan_mdf_blocks (sort_order, section, row_index, cells) VALUES (?, ?, ?, ?::jsonb)", args);
        }
    }

    private void insertCenterWithLines(DialPlanCenterDto c, int sortOrder, String operator) {
        KeyHolder kh = new GeneratedKeyHolder();
        String normStatus = normalizeStatus(c.status);
        jdbc.update(con -> {
            PreparedStatement ps = con.prepareStatement(
                "INSERT INTO dialplan_centers (center_key, sort_order, status, location, project, cm_customer_name, "
                + "source_sheet, use_vqueue, use_ivr, ap_url, profile_ext, profile_login, closed_at, notes, updated_by, updated_at) "
                + "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())",
                new String[]{"id"});
            ps.setString(1, safe(c.id));
            ps.setInt(2, sortOrder);
            ps.setString(3, normStatus);
            ps.setString(4, safe(c.location));
            ps.setString(5, safe(c.project));
            ps.setString(6, safe(c.cmCustomerName));
            ps.setString(7, safe(c.sourceSheet).isEmpty() ? "Dial-Plan" : safe(c.sourceSheet));
            ps.setBoolean(8, c.useVQueue);
            ps.setBoolean(9, c.useIvr);
            ps.setString(10, safe(c.apUrl));
            ps.setString(11, safe(c.profileExt));
            ps.setString(12, safe(c.profileLogin));
            ps.setString(13, safe(c.closedAt));
            ps.setString(14, safe(c.notes));
            ps.setString(15, safe(operator));
            return ps;
        }, kh);

        Number k = kh.getKey();
        long centerDbId = k != null ? k.longValue()
                : jdbc.queryForObject("SELECT id FROM dialplan_centers WHERE center_key = ?", Long.class, safe(c.id));

        if (c.lines != null && !c.lines.isEmpty()) {
            List<Object[]> lineArgs = new ArrayList<>(c.lines.size());
            int li = 0;
            for (DialPlanLineDto ln : c.lines) {
                if (ln == null) continue;
                lineArgs.add(new Object[]{
                    centerDbId, li++, safe(ln.subTask), safe(ln.mainNumber), safe(ln.carrier), safe(ln.ownerName),
                    safe(ln.incomingNumber), safe(ln.inboundRsi), safe(ln.ivrPdsChannel), safe(ln.ivrFwPilot),
                    safe(ln.agentTransferRsi), safe(ln.agentPilot), safe(ln.agentQueue), safe(ln.agentPg),
                    safe(ln.phoneExt), safe(ln.loginId), safe(ln.callType), safe(ln.entityNo),
                    safe(ln.trunkGroupNo), safe(ln.testIvrDn), safe(ln.note),
                    safe(ln.legacyIvrRsi), safe(ln.legacyIvrPilot), safe(ln.legacyIvrQueue),
                    safe(ln.legacyIvrPg), safe(ln.legacyRsiNote)
                });
            }
            jdbc.batchUpdate(
                "INSERT INTO dialplan_lines (center_id, line_order, sub_task, main_number, carrier, owner_name, "
                + "incoming_number, inbound_rsi, ivr_pds_channel, ivr_fw_pilot, agent_transfer_rsi, agent_pilot, "
                + "agent_queue, agent_pg, phone_ext, login_id, call_type, entity_no, trunk_group_no, test_ivr_dn, "
                + "note, legacy_ivr_rsi, legacy_ivr_pilot, legacy_ivr_queue, legacy_ivr_pg, legacy_rsi_note) "
                + "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                lineArgs);
        }
    }

    @Transactional
    public DialPlanCenterDto saveCenter(String centerKey, DialPlanCenterDto payload) {
        if (payload == null || safe(payload.project).isEmpty()) {
            throw new IllegalArgumentException("센터명(project)은 필수입니다.");
        }
        createBackupInternal("SAVE_CENTER");

        String key = safe(centerKey).isEmpty() ? safe(payload.id) : safe(centerKey);
        List<Long> ids = jdbc.query("SELECT id, sort_order FROM dialplan_centers WHERE center_key = ?",
                (rs, rn) -> rs.getLong("id"), key);

        String operator = auditService.currentUsername();
        if (ids.isEmpty()) {
            Integer maxSort = jdbc.queryForObject("SELECT COALESCE(MAX(sort_order), -1) FROM dialplan_centers", Integer.class);
            List<DialPlanCenterDto> existing = loadDatabase().centers;
            if (safe(payload.id).isEmpty()) payload.id = buildCenterId(payload.project, existing);
            insertCenterWithLines(payload, (maxSort != null ? maxSort : 0) + 1, operator);
        } else {
            long id = ids.get(0);
            Integer sortOrder = jdbc.queryForObject("SELECT sort_order FROM dialplan_centers WHERE id = ?", Integer.class, id);
            jdbc.update("DELETE FROM dialplan_centers WHERE id = ?", id);
            payload.id = key;
            insertCenterWithLines(payload, sortOrder != null ? sortOrder : 0, operator);
        }

        syncCenterToCustomer(payload, true);
        auditService.recordSimple("UPDATE", "DialPlan", "Center", payload.project, payload.cmCustomerName,
                payload.location, "센터 선번장 및 Config 프리셋 저장 (" + sizeOf(payload.lines) + "라인)");

        return loadCenterByKey(payload.id);
    }

    @Transactional
    public DialPlanCenterDto toggleCenterStatus(String centerKey) {
        DialPlanCenterDto c = loadCenterByKey(centerKey);
        if (c == null) throw new IllegalArgumentException("센터를 찾을 수 없습니다: " + centerKey);
        createBackupInternal("STATUS_CHANGE");

        boolean wasClosed = "closed".equalsIgnoreCase(c.status);
        String nextStatus = wasClosed ? "active" : "closed";
        String closedAt = wasClosed ? "" : new SimpleDateFormat("yyyy-MM-dd").format(new Date());

        jdbc.update(
            "UPDATE dialplan_centers SET status = ?, closed_at = ?, updated_by = ?, updated_at = NOW() WHERE center_key = ?",
            nextStatus, closedAt, auditService.currentUsername(), centerKey);

        auditService.recordSimple("UPDATE", "DialPlan", "CenterStatus", c.project, c.cmCustomerName, "",
                wasClosed ? "업무 종료 -> 운영 중으로 복구" : "운영 중 -> 업무 종료로 이동");
        return loadCenterByKey(centerKey);
    }

    @Transactional
    public CreateCenterPopupResponse createCenterFromPopup(CreateCenterPopupRequest req) throws Exception {
        if (req == null || req.customer == null || safe(req.customer.name).isEmpty()) {
            throw new IllegalArgumentException("센터명을 입력하세요.");
        }
        CustomerDto cust = req.customer;
        String cname = cust.name.trim();
        String loc = safe(cust.floor);
        boolean useLoc = !loc.isEmpty() && !"(위치 없음)".equals(loc) && !"-".equals(loc);

        // Normalize default folder paths if not specified
        if (cust.agentLogin == null || cust.agentLogin.isEmpty()) cust.agentLogin = buildSegs(useLoc ? loc : null, cname);
        if (cust.acdPosition == null || cust.acdPosition.isEmpty()) cust.acdPosition = buildSegs(useLoc ? loc : null, cname);
        if (cust.agentDn == null || cust.agentDn.isEmpty()) cust.agentDn = buildSegs(useLoc ? loc : null, cname);
        if (cust.place == null || cust.place.isEmpty()) cust.place = buildSegs(useLoc ? loc : null, cname);
        if (cust.rsi == null || cust.rsi.isEmpty()) cust.rsi = buildSegs(useLoc ? loc : null, cname);

        CreateCenterPopupResponse resp = new CreateCenterPopupResponse();

        if (req.createConfigFolders) {
            CenterRequest cr = new CenterRequest();
            cr.centerName = cname;
            cr.location = useLoc ? loc : "";
            cr.useVQueue = Boolean.TRUE.equals(cust.useVQueue);
            cr.useIvr = Boolean.TRUE.equals(cust.useIvr);
            CmCenterCreateResponse cmRes = centerService.createCenter(cr);
            resp.cmResult = cmRes;
            if (cmRes.failedCount > 0) {
                throw new IllegalStateException("Config 폴더 생성 중 일부 오류가 발생했습니다. 로그를 확인하세요.");
            }
            catalogLoader.invalidateCache();
        }

        createBackupInternal("CREATE_CENTER");
        CustomerDto savedCust = customerCatalog.upsertCustomer(cust);
        resp.customer = savedCust;

        DialPlanDatabaseDto db = loadDatabase();
        DialPlanCenterDto center = findMatchingCenter(db.centers, cname);
        if (center == null) {
            center = new DialPlanCenterDto();
            center.id = buildCenterId(cname, db.centers);
            center.status = "active";
            center.location = useLoc ? loc : "";
            center.project = cname;
            center.cmCustomerName = req.createConfigFolders ? cname : "";
            center.useVQueue = Boolean.TRUE.equals(cust.useVQueue);
            center.useIvr = Boolean.TRUE.equals(cust.useIvr);
            center.sourceSheet = "CenterAdd";
            center.notes = safe(cust.note);
            if (cust.oxePresets != null) {
                for (OxePresetDto p : cust.oxePresets) {
                    if (p == null) continue;
                    DialPlanLineDto ln = new DialPlanLineDto();
                    ln.subTask = safe(p.label);
                    ln.entityNo = safe(p.entityName).isEmpty() ? safe(p.entityNo) : (safe(p.entityNo) + " " + safe(p.entityName)).trim();
                    ln.agentPg = safe(p.agentPg);
                    ln.phoneExt = !safe(p.dnRange).isEmpty() ? safe(p.dnRange) : safe(p.sampleExt);
                    ln.loginId = !safe(p.ctiRange).isEmpty() ? safe(p.ctiRange) : safe(p.sampleLoginId);
                    ln.note = safe(p.note);
                    center.lines.add(ln);
                }
            }
            Integer maxSort = jdbc.queryForObject("SELECT COALESCE(MAX(sort_order), -1) FROM dialplan_centers", Integer.class);
            insertCenterWithLines(center, (maxSort != null ? maxSort : 0) + 1, auditService.currentUsername());
        } else {
            center.status = "active";
            if (useLoc) center.location = loc;
            if (req.createConfigFolders) center.cmCustomerName = cname;
            center.useVQueue = Boolean.TRUE.equals(cust.useVQueue);
            center.useIvr = Boolean.TRUE.equals(cust.useIvr);
            saveCenter(center.id, center);
        }

        resp.center = loadCenterByKey(center.id);
        resp.message = "신규 센터 등록 완료: " + cname;
        auditService.recordSimple("CREATE", "Center", "Center", cname, cname, loc,
                "센터 추가 (Config생성=" + req.createConfigFolders + ")");
        return resp;
    }

    @Transactional
    public DeleteCenterResponse deleteCenterFull(String centerKey, boolean deleteConfig) throws Exception {
        DialPlanCenterDto center = loadCenterByKey(centerKey);
        if (center == null) throw new IllegalArgumentException("센터를 찾을 수 없습니다: " + centerKey);

        DeleteCenterResponse resp = new DeleteCenterResponse();
        resp.centerId = center.id;
        resp.project = center.project;

        String linkName = !safe(center.cmCustomerName).isEmpty() ? safe(center.cmCustomerName) : safe(center.project);
        if (deleteConfig && !linkName.isEmpty()) {
            CenterRequest req = new CenterRequest();
            req.centerName = linkName;
            req.location = center.location;
            req.deleteLocationIfSpecified = false;
            CmCenterDeleteResponse cmRes = centerService.deleteCenterArtifacts(req);
            resp.cmResult = cmRes;
            catalogLoader.invalidateCache();
            customerCatalog.deleteByName(linkName);
        }

        createBackupInternal("DELETE_CENTER");
        jdbc.update("DELETE FROM dialplan_centers WHERE center_key = ?", center.id);
        auditService.recordSimple("DELETE", "DialPlan", "Center", center.project, linkName, center.location,
                "센터 완전 삭제 (Config삭제=" + deleteConfig + ")");

        resp.message = "센터 삭제 완료: " + center.project;
        return resp;
    }

    public EmptyNumberReportDto findEmptyNumbers() {
        DialPlanDatabaseDto db = loadDatabase();
        EmptyNumberReportDto report = new EmptyNumberReportDto();

        Set<Integer> usedEntities = new HashSet<>();
        for (EntityMasterRowDto e : db.entities) {
            Integer n = parseLeadingInt(e.entityNo);
            if (n != null) usedEntities.add(n);
        }
        for (DialPlanCenterDto c : db.centers) {
            if ("closed".equalsIgnoreCase(c.status)) continue;
            for (DialPlanLineDto l : c.lines) {
                Integer n = parseLeadingInt(l.entityNo);
                if (n != null) usedEntities.add(n);
            }
        }
        for (int i = 10; i <= 150; i++) {
            if (!usedEntities.contains(i)) report.freeEntityNumbers.add(String.valueOf(i));
        }

        Set<Integer> usedPrefixes = new HashSet<>();
        for (DialPlanCenterDto c : db.centers) {
            if ("closed".equalsIgnoreCase(c.status)) continue;
            for (DialPlanLineDto l : c.lines) {
                collect6xxPrefixes(l.inboundRsi, usedPrefixes);
                collect6xxPrefixes(l.agentTransferRsi, usedPrefixes);
                collect6xxPrefixes(l.agentPilot, usedPrefixes);
                collect6xxPrefixes(l.agentQueue, usedPrefixes);
                collect6xxPrefixes(l.agentPg, usedPrefixes);
            }
        }
        for (int p = 600; p <= 699; p++) {
            if (!usedPrefixes.contains(p)) report.freeCenter6xxPrefixes.add(p + "xx");
        }

        Set<Integer> usedIvrDns = new HashSet<>();
        for (IpIvrChannelRowDto ch : db.ipIvrChannels) expandIntRanges(ch.ivrDn, usedIvrDns);
        for (DialPlanCenterDto c : db.centers) {
            if ("closed".equalsIgnoreCase(c.status)) continue;
            for (DialPlanLineDto l : c.lines) {
                expandIntRanges(l.ivrPdsChannel, usedIvrDns);
                expandIntRanges(l.testIvrDn, usedIvrDns);
            }
        }
        report.freeIvrDns.addAll(findGapRanges(usedIvrDns, 21001, 21120));
        report.freeIvrDns.addAll(findGapRanges(usedIvrDns, 22001, 22120));
        report.freeIvrDns.addAll(findGapRanges(usedIvrDns, 23001, 23100));

        Set<Integer> usedDvg = new HashSet<>();
        for (DvgPromptRowDto d : db.dvgPrompts) {
            if (safe(d.dvgNo).isEmpty()) continue;
            String txt = (safe(d.category) + " " + safe(d.subCategory) + " " + safe(d.content)).trim();
            boolean hasOwner = !txt.isEmpty() && !txt.contains("미사용") && !txt.contains("사용안함");
            if (!hasOwner) continue;
            Integer dvgNum = parseLeadingInt(d.dvgNo);
            if (dvgNum != null) usedDvg.add(dvgNum);
        }

        Object[][] bands = {
            {"700~799", 700, 799}, {"800~899", 800, 899}, {"900~999", 900, 999}, {"1800~1899", 1800, 1899}
        };
        for (Object[] b : bands) {
            List<String> free = new ArrayList<>();
            int min = (Integer) b[1], max = (Integer) b[2];
            for (int n = min; n <= max; n++) {
                if (!usedDvg.contains(n)) free.add(String.valueOf(n));
            }
            report.freeDvgByBand.put((String) b[0], free);
        }
        return report;
    }

    private static DialPlanBackupMetaDto mapBackupMeta(java.sql.ResultSet rs) throws java.sql.SQLException {
        SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd HH:mm:ss");
        DialPlanBackupMetaDto d = new DialPlanBackupMetaDto();
        d.id = rs.getLong("id");
        d.backupName = safe(rs.getString("backup_name"));
        d.reason = safe(rs.getString("reason"));
        d.memo = safe(rs.getString("memo"));
        d.sizeBytes = rs.getLong("size_bytes");
        d.createdBy = safe(rs.getString("created_by"));
        Timestamp ts = rs.getTimestamp("created_at");
        d.createdAt = ts != null ? sdf.format(ts) : "";
        return d;
    }

    public List<DialPlanBackupMetaDto> listBackups() {
        return jdbc.query(
            "SELECT id, backup_name, reason, COALESCE(memo, '') AS memo, size_bytes, created_by, created_at FROM dialplan_backups ORDER BY created_at DESC, id DESC",
            (rs, rn) -> mapBackupMeta(rs));
    }

    public DialPlanBackupMetaDto getBackupMeta(long backupId) {
        List<DialPlanBackupMetaDto> rows = jdbc.query(
            "SELECT id, backup_name, reason, COALESCE(memo, '') AS memo, size_bytes, created_by, created_at FROM dialplan_backups WHERE id = ?",
            (rs, rn) -> mapBackupMeta(rs), backupId);
        if (rows.isEmpty()) throw new IllegalArgumentException("백업을 찾을 수 없습니다: id=" + backupId);
        return rows.get(0);
    }

    public DialPlanDatabaseDto loadBackupDatabase(long backupId) {
        List<String> payloads = jdbc.query(
                "SELECT payload::text FROM dialplan_backups WHERE id = ?",
                (rs, rn) -> rs.getString(1), backupId);
        if (payloads.isEmpty()) throw new IllegalArgumentException("백업을 찾을 수 없습니다: id=" + backupId);
        try {
            return mapper.readValue(payloads.get(0), DialPlanDatabaseDto.class);
        } catch (Exception ex) {
            throw new IllegalStateException("백업 JSON 파싱 실패: " + ex.getMessage(), ex);
        }
    }

    public DialPlanBackupPreviewResponse previewBackup(long backupId) {
        DialPlanBackupMetaDto meta = getBackupMeta(backupId);
        DialPlanDatabaseDto backupDb = loadBackupDatabase(backupId);
        DialPlanDatabaseDto liveDb = loadDatabase();

        DialPlanBackupPreviewResponse resp = new DialPlanBackupPreviewResponse();
        resp.meta = meta;
        resp.database = backupDb;
        resp.backupCenterCount = backupDb.centers != null ? backupDb.centers.size() : 0;
        resp.backupLineCount = countLines(backupDb);
        resp.liveCenterCount = liveDb.centers != null ? liveDb.centers.size() : 0;
        resp.liveLineCount = countLines(liveDb);

        Map<String, DialPlanCenterDto> bMap = new LinkedHashMap<>();
        if (backupDb.centers != null) {
            for (DialPlanCenterDto c : backupDb.centers) bMap.put(safe(c.id), c);
        }
        Map<String, DialPlanCenterDto> lMap = new LinkedHashMap<>();
        if (liveDb.centers != null) {
            for (DialPlanCenterDto c : liveDb.centers) lMap.put(safe(c.id), c);
        }

        Set<String> keys = new HashSet<>();
        keys.addAll(bMap.keySet());
        keys.addAll(lMap.keySet());
        List<String> orderedKeys = new ArrayList<>();
        if (liveDb.centers != null) {
            for (DialPlanCenterDto c : liveDb.centers) {
                String k = safe(c.id);
                if (!orderedKeys.contains(k)) orderedKeys.add(k);
            }
        }
        if (backupDb.centers != null) {
            for (DialPlanCenterDto c : backupDb.centers) {
                String k = safe(c.id);
                if (!orderedKeys.contains(k)) orderedKeys.add(k);
            }
        }
        for (String k : keys) {
            if (!orderedKeys.contains(k)) orderedKeys.add(k);
        }

        for (String k : orderedKeys) {
            DialPlanCenterDto b = bMap.get(k);
            DialPlanCenterDto l = lMap.get(k);
            DialPlanCenterDiffDto d = new DialPlanCenterDiffDto();
            d.centerId = k;
            d.project = l != null ? safe(l.project) : (b != null ? safe(b.project) : k);
            d.backupLines = b != null && b.lines != null ? b.lines.size() : 0;
            d.liveLines = l != null && l.lines != null ? l.lines.size() : 0;
            d.backupStatus = b != null ? safe(b.status) : "";
            d.liveStatus = l != null ? safe(l.status) : "";
            if (b == null && l != null) {
                d.changeType = "ADDED";
            } else if (b != null && l == null) {
                d.changeType = "REMOVED";
            } else if (b != null && l != null) {
                d.changeType = centerSignature(b).equals(centerSignature(l)) ? "UNCHANGED" : "MODIFIED";
            }
            resp.centerDiffs.add(d);
        }
        return resp;
    }

    private static int countLines(DialPlanDatabaseDto db) {
        if (db == null || db.centers == null) return 0;
        int sum = 0;
        for (DialPlanCenterDto c : db.centers) {
            sum += (c.lines != null ? c.lines.size() : 0);
        }
        return sum;
    }

    private String centerSignature(DialPlanCenterDto c) {
        try {
            return safe(c.status) + "|" + safe(c.location) + "|" + safe(c.project) + "|"
                    + safe(c.cmCustomerName) + "|" + c.useVQueue + "|" + c.useIvr + "|"
                    + safe(c.apUrl) + "|" + safe(c.profileExt) + "|" + safe(c.profileLogin) + "|"
                    + mapper.writeValueAsString(c.lines);
        } catch (Exception ex) {
            return safe(c.project) + ":" + (c.lines != null ? c.lines.size() : 0);
        }
    }

    @Transactional
    public DialPlanBackupMetaDto createManualBackup(String memo) {
        DialPlanDatabaseDto cur = loadDatabase();
        String cleanMemo = safe(memo);
        if (cleanMemo.isEmpty()) cleanMemo = "수동 버전 저장";
        long newId = insertBackupRow(cur, "MANUAL", cleanMemo);
        auditService.recordSimple("CREATE", "DialPlan", "Backup", "backup#" + newId, "", "",
                "선번장 수동 버전 생성: " + cleanMemo);
        return getBackupMeta(newId);
    }

    @Transactional
    public DialPlanDatabaseDto restoreBackup(long backupId) {
        DialPlanDatabaseDto restored = loadBackupDatabase(backupId);

        createBackupInternal("PRE_RESTORE");
        replaceDatabaseContents(restored, auditService.currentUsername());
        syncAllLinkedCentersToCustomers(restored);
        auditService.recordSimple("RESTORE", "DialPlan", "Backup", "backup#" + backupId, "", "", "선번장 시점 백업 복원");
        return loadDatabase();
    }

    public void createBackupInternal(String reason) {
        try {
            DialPlanDatabaseDto cur = loadDatabase();
            if (cur.centers.isEmpty() && cur.priTrunks.isEmpty() && cur.dvgPrompts.isEmpty()) return;
            insertBackupRow(cur, safe(reason).isEmpty() ? "SAVE" : reason, "");

            int maxKeep = Math.max(5, portalProps.getMaxBackups());
            jdbc.update(
                "DELETE FROM dialplan_backups WHERE reason <> 'MANUAL' AND id NOT IN "
                + "(SELECT id FROM dialplan_backups WHERE reason <> 'MANUAL' ORDER BY created_at DESC, id DESC LIMIT ?)",
                maxKeep);
        } catch (Exception ignored) {
        }
    }

    private long insertBackupRow(DialPlanDatabaseDto cur, String reason, String memo) {
        try {
            String json = mapper.writeValueAsString(cur);
            String stamp = new SimpleDateFormat("yyyyMMdd_HHmmss_SSS", Locale.ROOT).format(new Date());
            String name = "dialplan_db_" + stamp + ".json";
            byte[] utf8 = json.getBytes("UTF-8");
            GeneratedKeyHolder kh = new GeneratedKeyHolder();
            jdbc.update(con -> {
                PreparedStatement ps = con.prepareStatement(
                        "INSERT INTO dialplan_backups (backup_name, reason, memo, payload, size_bytes, created_by) VALUES (?, ?, ?, ?::jsonb, ?, ?)",
                        new String[]{"id"});
                ps.setString(1, name);
                ps.setString(2, reason);
                ps.setString(3, safe(memo));
                ps.setString(4, json);
                ps.setLong(5, utf8.length);
                ps.setString(6, auditService.currentUsername());
                return ps;
            }, kh);
            Number key = kh.getKey();
            return key != null ? key.longValue() : 0L;
        } catch (Exception ex) {
            throw new IllegalStateException("선번장 버전 저장 실패: " + ex.getMessage(), ex);
        }
    }

    public DialPlanCenterDto loadCenterByKey(String centerKey) {
        List<DialPlanCenterDto> all = loadDatabase().centers;
        for (DialPlanCenterDto c : all) {
            if (c.id.equalsIgnoreCase(safe(centerKey))) return c;
        }
        return null;
    }

    private void syncAllLinkedCentersToCustomers(DialPlanDatabaseDto db) {
        if (db == null || db.centers == null) return;
        for (DialPlanCenterDto c : db.centers) {
            syncCenterToCustomer(c, true);
        }
    }

    public void syncCenterToCustomer(DialPlanCenterDto center, boolean overwritePresetsIfNonEmpty) {
        if (center == null) return;
        String linkName = !safe(center.cmCustomerName).isEmpty() ? safe(center.cmCustomerName) : safe(center.project);
        if (linkName.isEmpty()) return;

        CustomerDto cust = customerCatalog.findDtoByName(linkName);
        if (cust == null) return;

        boolean changed = false;
        if (safe(cust.floor).isEmpty() && !safe(center.location).isEmpty()) {
            cust.floor = center.location.trim();
            changed = true;
        }
        if (!Boolean.valueOf(center.useVQueue).equals(cust.useVQueue)) {
            cust.useVQueue = center.useVQueue;
            changed = true;
        }
        if (!Boolean.valueOf(center.useIvr).equals(cust.useIvr)) {
            cust.useIvr = center.useIvr;
            changed = true;
        }
        if (overwritePresetsIfNonEmpty) {
            List<OxePresetDto> built = buildPresetsFromCenter(center);
            if (!built.isEmpty()) {
                cust.oxePresets = built;
                changed = true;
            } else if (cust.oxePresets != null && !cust.oxePresets.isEmpty()
                    && (!safe(center.profileExt).isEmpty() || !safe(center.profileLogin).isEmpty())) {
                for (OxePresetDto p : cust.oxePresets) {
                    if (p == null) continue;
                    if (!safe(center.profileExt).isEmpty()) p.sampleExt = safe(center.profileExt);
                    if (!safe(center.profileLogin).isEmpty()) p.sampleLoginId = safe(center.profileLogin);
                }
                changed = true;
            }
        }
        if (changed) {
            customerCatalog.upsertCustomer(cust);
        }
    }

    public static List<OxePresetDto> buildPresetsFromCenter(DialPlanCenterDto center) {
        List<OxePresetDto> result = new ArrayList<>();
        if (center == null || center.lines == null) return result;

        String manualExt = safe(center.profileExt);
        String manualLogin = safe(center.profileLogin);

        String centerMinExt = "";
        String centerMinLogin = "";
        for (DialPlanLineDto ln : center.lines) {
            if (ln == null) continue;
            centerMinExt = pickSmallerPreferred(centerMinExt, extractMinNumber(safe(ln.phoneExt), "3"), "3");
            centerMinLogin = pickSmallerPreferred(centerMinLogin, extractMinNumber(safe(ln.loginId), "7"), "7");
        }

        Set<String> seen = new HashSet<>();
        int idx = 1;
        for (DialPlanLineDto ln : center.lines) {
            if (ln == null) continue;
            String entRaw = safe(ln.entityNo);
            String pgRaw = safe(ln.agentPg);
            String extRaw = safe(ln.phoneExt);
            String loginRaw = safe(ln.loginId);
            if (entRaw.isEmpty() && pgRaw.isEmpty() && extRaw.isEmpty() && loginRaw.isEmpty()) continue;

            String[] entSplit = splitEntityNoAndName(entRaw);
            String entNo = entSplit[0];
            String entName = entSplit[1];
            String dedupeKey = (entNo + "|" + pgRaw + "|" + extRaw + "|" + loginRaw).toLowerCase(Locale.ROOT);
            if (!seen.add(dedupeKey)) continue;

            String subLabel = !safe(ln.subTask).isEmpty() ? safe(ln.subTask)
                    : (!safe(ln.mainNumber).isEmpty() ? safe(ln.mainNumber) : (safe(center.project) + " #" + idx));
            String suffix = "Ent " + (entNo.isEmpty() ? "-" : entNo) + " / PG " + (pgRaw.isEmpty() ? "-" : pgRaw);

            String lineExt = extractMinNumber(extRaw, "3");
            String lineLogin = extractMinNumber(loginRaw, "7");
            String autoExt = (!lineExt.isEmpty() && (lineExt.startsWith("3") || !centerMinExt.startsWith("3")))
                    ? lineExt : (!centerMinExt.isEmpty() ? centerMinExt : lineExt);
            String autoLogin = (!lineLogin.isEmpty() && (lineLogin.startsWith("7") || !centerMinLogin.startsWith("7")))
                    ? lineLogin : (!centerMinLogin.isEmpty() ? centerMinLogin : lineLogin);
            String resolvedExt = !manualExt.isEmpty() ? manualExt : autoExt;
            String resolvedLogin = !manualLogin.isEmpty() ? manualLogin : autoLogin;

            OxePresetDto p = new OxePresetDto();
            p.label = subLabel + " (" + suffix + ")";
            p.entityNo = entNo;
            p.entityName = entName;
            p.agentPg = extractFirstDigits(pgRaw);
            p.sampleExt = resolvedExt;
            p.sampleLoginId = resolvedLogin;
            p.source = "Dial-Plan";
            p.dnRange = extRaw;
            p.ctiRange = loginRaw;
            p.note = safe(ln.note);
            result.add(p);
            idx++;
        }
        return result;
    }

    public static String buildCenterId(String project, List<DialPlanCenterDto> existing) {
        String base = safe(project).replaceAll("[^0-9A-Za-z가-힣]+", "_").replaceAll("^_+|_+$", "");
        if (base.isEmpty()) base = "center";
        Set<String> used = new HashSet<>();
        if (existing != null) {
            for (DialPlanCenterDto c : existing) {
                if (c != null && !safe(c.id).isEmpty()) used.add(c.id.toLowerCase(Locale.ROOT));
            }
        }
        String cand = base;
        int seq = 2;
        while (used.contains(cand.toLowerCase(Locale.ROOT))) {
            cand = base + "_" + seq++;
        }
        return cand;
    }

    public Map<String, String> loadApUrlsByCustomerKey() {
        Map<String, String> projectMap = new LinkedHashMap<>();
        Map<String, String> cmMap = new LinkedHashMap<>();
        jdbc.query(
            "SELECT cm_customer_name, project, ap_url FROM dialplan_centers "
            + "WHERE COALESCE(ap_url, '') <> '' ORDER BY sort_order, id",
            rs -> {
                String url = safe(rs.getString("ap_url"));
                if (url.isEmpty()) return;
                String cm = safe(rs.getString("cm_customer_name")).toLowerCase(Locale.ROOT);
                String proj = safe(rs.getString("project")).toLowerCase(Locale.ROOT);
                if (!cm.isEmpty()) cmMap.putIfAbsent(cm, url);
                if (!proj.isEmpty()) projectMap.putIfAbsent(proj, url);
            });
        Map<String, String> merged = new LinkedHashMap<>(projectMap);
        merged.putAll(cmMap);
        return merged;
    }

    public String findApUrlForCustomer(String customerName) {
        String cname = safe(customerName);
        if (cname.isEmpty()) return "";
        DialPlanDatabaseDto db = loadDatabase();
        if (db == null || db.centers == null) return "";
        for (DialPlanCenterDto c : db.centers) {
            if (c != null && !safe(c.apUrl).isEmpty() && cname.equalsIgnoreCase(safe(c.cmCustomerName))) {
                return safe(c.apUrl);
            }
        }
        for (DialPlanCenterDto c : db.centers) {
            if (c != null && !safe(c.apUrl).isEmpty() && cname.equalsIgnoreCase(safe(c.project))) {
                return safe(c.apUrl);
            }
        }
        return "";
    }

    @Transactional
    public int syncApUrlForCenters(
            String oldNormalizedWebUrl,
            String newNormalizedWebUrl,
            String displayUrl,
            List<String> targetCenters,
            String operator) {
        String oldNorm = normalizeApUrlKey(oldNormalizedWebUrl);
        String newNorm = normalizeApUrlKey(newNormalizedWebUrl);
        String storeUrl = safe(displayUrl).isEmpty() ? safe(newNormalizedWebUrl) : safe(displayUrl);
        String op = safe(operator).isEmpty() ? auditService.currentUsername() : safe(operator);

        Set<String> targetLower = new HashSet<>();
        if (targetCenters != null) {
            for (String cn : targetCenters) {
                String t = safe(cn);
                if (!t.isEmpty()) targetLower.add(t.toLowerCase(Locale.ROOT));
            }
        }

        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT id, status, cm_customer_name, project, ap_url FROM dialplan_centers");
        int changed = 0;
        for (Map<String, Object> row : rows) {
            String status = normalizeStatus(row.get("status") != null ? String.valueOf(row.get("status")) : "");
            if ("closed".equals(status)) continue;
            long id = ((Number) row.get("id")).longValue();
            String cm = safe(row.get("cm_customer_name") != null ? String.valueOf(row.get("cm_customer_name")) : "");
            String proj = safe(row.get("project") != null ? String.valueOf(row.get("project")) : "");
            String curAp = safe(row.get("ap_url") != null ? String.valueOf(row.get("ap_url")) : "");
            String curNorm = normalizeApUrlKey(curAp);

            boolean matchedTarget = (!cm.isEmpty() && targetLower.contains(cm.toLowerCase(Locale.ROOT)))
                    || (!proj.isEmpty() && targetLower.contains(proj.toLowerCase(Locale.ROOT)));

            if (matchedTarget) {
                if (!storeUrl.equals(curAp)) {
                    jdbc.update(
                            "UPDATE dialplan_centers SET ap_url = ?, updated_by = ?, updated_at = NOW() WHERE id = ?",
                            storeUrl, op, id);
                    changed++;
                }
            } else if (!curNorm.isEmpty() && (curNorm.equals(oldNorm) || curNorm.equals(newNorm))) {
                jdbc.update(
                        "UPDATE dialplan_centers SET ap_url = '', updated_by = ?, updated_at = NOW() WHERE id = ?",
                        op, id);
                changed++;
            }
        }
        return changed;
    }

    @Transactional
    public int clearApUrlMatching(String normalizedWebUrl, String operator) {
        String targetNorm = normalizeApUrlKey(normalizedWebUrl);
        if (targetNorm.isEmpty()) return 0;
        String op = safe(operator).isEmpty() ? auditService.currentUsername() : safe(operator);
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT id, ap_url FROM dialplan_centers WHERE COALESCE(ap_url, '') <> ''");
        int changed = 0;
        for (Map<String, Object> row : rows) {
            long id = ((Number) row.get("id")).longValue();
            String curAp = safe(row.get("ap_url") != null ? String.valueOf(row.get("ap_url")) : "");
            if (targetNorm.equals(normalizeApUrlKey(curAp))) {
                jdbc.update(
                        "UPDATE dialplan_centers SET ap_url = '', updated_by = ?, updated_at = NOW() WHERE id = ?",
                        op, id);
                changed++;
            }
        }
        return changed;
    }

    private static String normalizeApUrlKey(String raw) {
        String s = MediaHttpSupport.normalizeBaseUrl(raw);
        if (s.isEmpty()) return "";
        if (s.toLowerCase(Locale.ROOT).endsWith("/login")) {
            s = s.substring(0, s.length() - 6);
        }
        return MediaHttpSupport.normalizeBaseUrl(s).toLowerCase(Locale.ROOT);
    }

    private static DialPlanCenterDto findMatchingCenter(List<DialPlanCenterDto> centers, String cname) {
        for (DialPlanCenterDto c : centers) {
            if (cname.equalsIgnoreCase(safe(c.cmCustomerName)) || cname.equalsIgnoreCase(safe(c.project))) return c;
        }
        return null;
    }

    private static List<String> buildSegs(String loc, String cname) {
        List<String> list = new ArrayList<>();
        if (loc != null && !loc.trim().isEmpty()) list.add(loc.trim());
        list.add(cname);
        return list;
    }

    private static String normalizeStatus(String status) {
        if (status == null || status.trim().isEmpty()) return "active";
        String s = status.trim().toLowerCase(Locale.ROOT);
        if ("test".equals(s) || s.contains("테스트")) return "test";
        if ("closed".equals(s) || s.contains("종료")) return "closed";
        return "active";
    }

    private static String[] splitEntityNoAndName(String raw) {
        if (raw == null || raw.trim().isEmpty()) return new String[]{"", ""};
        String t = raw.trim();
        Matcher m = RX_DIGITS.matcher(t);
        if (m.find()) {
            String no = m.group();
            String name = t.substring(m.end()).replaceAll("^[\\s\\-)(\\/]+|[\\s\\-)(\\/]+$", "");
            return new String[]{no, name};
        }
        return new String[]{"", t};
    }

    private static String extractFirstDigits(String raw) {
        Matcher m = RX_DIGITS.matcher(safe(raw));
        return m.find() ? m.group() : "";
    }

    private static String extractMinNumber(String raw, String preferredPrefix) {
        String s = safe(raw);
        if (s.isEmpty()) return "";
        List<String> tokens = new ArrayList<>();
        Matcher rm = Pattern.compile("(\\d{4,5})\\s*[~～-]\\s*(\\d{4,5})").matcher(s);
        while (rm.find()) {
            String a = rm.group(1);
            String b = rm.group(2);
            tokens.add(Integer.parseInt(a) <= Integer.parseInt(b) ? a : b);
        }
        Matcher m = Pattern.compile("\\d{4,5}").matcher(s);
        while (m.find()) {
            tokens.add(m.group());
        }
        if (tokens.isEmpty()) return "";

        String best5Pref = "";
        String best5Any = "";
        String best4Pref = "";
        String best4Any = "";
        for (String tok : tokens) {
            if (tok.length() == 5) {
                if (preferredPrefix != null && !preferredPrefix.isEmpty() && tok.startsWith(preferredPrefix)) {
                    best5Pref = pickSmallerExt(best5Pref, tok);
                }
                best5Any = pickSmallerExt(best5Any, tok);
            } else {
                if (preferredPrefix != null && !preferredPrefix.isEmpty() && tok.startsWith(preferredPrefix)) {
                    best4Pref = pickSmallerExt(best4Pref, tok);
                }
                best4Any = pickSmallerExt(best4Any, tok);
            }
        }
        if (!best5Pref.isEmpty()) return best5Pref;
        if (!best5Any.isEmpty()) return best5Any;
        if (!best4Pref.isEmpty()) return best4Pref;
        return best4Any;
    }

    private static String pickSmallerExt(String cur, String cand) {
        if (cand == null || cand.isEmpty()) return cur == null ? "" : cur;
        if (cur == null || cur.isEmpty()) return cand;
        try {
            return Integer.parseInt(cand) < Integer.parseInt(cur) ? cand : cur;
        } catch (NumberFormatException ex) {
            return cur;
        }
    }

    private static String pickSmallerPreferred(String cur, String cand, String preferredPrefix) {
        if (cand == null || cand.isEmpty()) return cur == null ? "" : cur;
        if (cur == null || cur.isEmpty()) return cand;
        if (preferredPrefix != null && !preferredPrefix.isEmpty()) {
            boolean curPref = cur.length() == 5 && cur.startsWith(preferredPrefix);
            boolean candPref = cand.length() == 5 && cand.startsWith(preferredPrefix);
            if (curPref != candPref) return candPref ? cand : cur;
        }
        return pickSmallerExt(cur, cand);
    }

    private static Integer parseLeadingInt(String text) {
        Matcher m = RX_DIGITS.matcher(safe(text));
        if (!m.find()) return null;
        try { return Integer.parseInt(m.group()); } catch (Exception ex) { return null; }
    }

    private static void collect6xxPrefixes(String text, Set<Integer> used) {
        Matcher m = RX_6XX.matcher(safe(text));
        while (m.find()) {
            try { used.add(Integer.parseInt(m.group(1))); } catch (Exception ignored) {}
        }
    }

    private static void expandIntRanges(String text, Set<Integer> target) {
        String s = safe(text);
        if (s.isEmpty()) return;
        Matcher mr = RX_RANGE5.matcher(s);
        while (mr.find()) {
            int a = Integer.parseInt(mr.group(1));
            int b = Integer.parseInt(mr.group(2));
            if (b >= a && (b - a) <= 500) {
                for (int n = a; n <= b; n++) target.add(n);
            }
        }
        Matcher mn = RX_NUM5.matcher(s);
        while (mn.find()) {
            target.add(Integer.parseInt(mn.group(1)));
        }
    }

    private static List<String> findGapRanges(Set<Integer> used, int min, int max) {
        List<String> gaps = new ArrayList<>();
        Integer start = null;
        for (int n = min; n <= max; n++) {
            boolean isUsed = used.contains(n);
            if (!isUsed && start == null) start = n;
            else if (isUsed && start != null) {
                gaps.add(start == (n - 1) ? String.valueOf(start) : (start + "~" + (n - 1)));
                start = null;
            }
        }
        if (start != null) {
            gaps.add(start == max ? String.valueOf(start) : (start + "~" + max));
        }
        return gaps;
    }

    private List<String> parseStringList(String json) {
        if (json == null || json.trim().isEmpty()) return new ArrayList<>();
        try {
            List<String> res = mapper.readValue(json, new TypeReference<List<String>>() {});
            return res != null ? res : new ArrayList<>();
        } catch (Exception ex) {
            return new ArrayList<>();
        }
    }

    private String toJson(List<String> list) {
        try { return mapper.writeValueAsString(list != null ? list : new ArrayList<>()); }
        catch (Exception ex) { return "[]"; }
    }

    private static int sizeOf(List<?> list) { return list == null ? 0 : list.size(); }
    private static String safe(String s) { return s == null ? "" : s.trim(); }
}
