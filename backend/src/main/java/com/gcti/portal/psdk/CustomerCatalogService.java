package com.gcti.portal.psdk;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.gcti.portal.dto.DialPlanDtos.CustomerDto;
import com.gcti.portal.dto.DialPlanDtos.OxePresetDto;
import java.sql.PreparedStatement;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.jdbc.support.KeyHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class CustomerCatalogService {

    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class CustomerRecord {
        public String name;
        public String floor;
        public List<String> agentLogin;
        public List<String> acdPosition;
        public List<String> agentDn;
        public List<String> place;
        public List<String> rsi;
        public Boolean useVQueue;
        public Boolean useIvr;
        public String note;
    }

    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;
    private volatile List<CustomerDto> cachedDtos;

    public CustomerCatalogService(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
        this.mapper = new ObjectMapper();
        this.mapper.configure(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES, false);
    }

    public void invalidateCache() {
        cachedDtos = null;
    }

    public List<CustomerDto> loadAllDtos() {
        List<CustomerDto> snap = cachedDtos;
        if (snap != null) return snap;

        synchronized (this) {
            if (cachedDtos != null) return cachedDtos;

            Map<Long, List<OxePresetDto>> presetsByCust = new HashMap<>();
            jdbc.query(
                "SELECT customer_id, label, entity_no, entity_name, agent_pg, sample_ext, sample_login_id, source, dn_range, cti_range, note "
                + "FROM cm_oxe_presets ORDER BY customer_id, sort_order, id",
                rs -> {
                    long cid = rs.getLong("customer_id");
                    OxePresetDto p = new OxePresetDto();
                    p.label = safe(rs.getString("label"));
                    p.entityNo = safe(rs.getString("entity_no"));
                    p.entityName = safe(rs.getString("entity_name"));
                    p.agentPg = safe(rs.getString("agent_pg"));
                    p.sampleExt = safe(rs.getString("sample_ext"));
                    p.sampleLoginId = safe(rs.getString("sample_login_id"));
                    p.source = safe(rs.getString("source"));
                    p.dnRange = safe(rs.getString("dn_range"));
                    p.ctiRange = safe(rs.getString("cti_range"));
                    p.note = safe(rs.getString("note"));
                    presetsByCust.computeIfAbsent(cid, k -> new ArrayList<>()).add(p);
                });

            List<CustomerDto> list = jdbc.query(
                "SELECT id, name, floor, agent_login_folders::text AS al, acd_position_folders::text AS acd, "
                + "agent_dn_folders::text AS dn, place_folders::text AS pl, rsi_folders::text AS rsi, "
                + "use_vqueue, use_ivr, note FROM cm_customers ORDER BY id",
                (rs, rowNum) -> {
                    long id = rs.getLong("id");
                    CustomerDto dto = new CustomerDto();
                    dto.name = safe(rs.getString("name"));
                    dto.floor = safe(rs.getString("floor"));
                    dto.agentLogin = parseStringList(rs.getString("al"));
                    dto.acdPosition = parseStringList(rs.getString("acd"));
                    dto.agentDn = parseStringList(rs.getString("dn"));
                    dto.place = parseStringList(rs.getString("pl"));
                    dto.rsi = parseStringList(rs.getString("rsi"));
                    dto.useVQueue = rs.getBoolean("use_vqueue");
                    dto.useIvr = rs.getBoolean("use_ivr");
                    dto.note = safe(rs.getString("note"));
                    dto.oxePresets = presetsByCust.getOrDefault(id, new ArrayList<>());
                    return dto;
                });

            cachedDtos = Collections.unmodifiableList(list);
            return cachedDtos;
        }
    }

    public List<CustomerRecord> loadAll() {
        List<CustomerDto> dtos = loadAllDtos();
        List<CustomerRecord> records = new ArrayList<>(dtos.size());
        for (CustomerDto d : dtos) {
            records.add(toRecord(d));
        }
        return records;
    }

    public CustomerRecord findByName(String name) {
        if (name == null || name.trim().isEmpty()) return null;
        String target = name.trim();
        for (CustomerDto c : loadAllDtos()) {
            if (c.name != null && c.name.trim().equals(target)) return toRecord(c);
        }
        for (CustomerDto c : loadAllDtos()) {
            if (c.name != null && c.name.trim().equalsIgnoreCase(target)) return toRecord(c);
        }
        return null;
    }

    public CustomerDto findDtoByName(String name) {
        if (name == null || name.trim().isEmpty()) return null;
        String target = name.trim();
        for (CustomerDto c : loadAllDtos()) {
            if (c.name != null && c.name.trim().equalsIgnoreCase(target)) return c;
        }
        return null;
    }

    @Transactional
    public CustomerDto upsertCustomer(CustomerDto dto) {
        if (dto == null || dto.name == null || dto.name.trim().isEmpty()) {
            throw new IllegalArgumentException("고객사 이름이 필요합니다.");
        }
        String name = dto.name.trim();
        List<Long> ids = jdbc.query(
                "SELECT id FROM cm_customers WHERE LOWER(name) = LOWER(?)",
                (rs, rn) -> rs.getLong("id"), name);

        String alJson = toJson(dto.agentLogin);
        String acdJson = toJson(dto.acdPosition);
        String dnJson = toJson(dto.agentDn);
        String plJson = toJson(dto.place);
        String rsiJson = toJson(dto.rsi);

        Long custId;
        if (ids.isEmpty()) {
            KeyHolder kh = new GeneratedKeyHolder();
            jdbc.update(con -> {
                PreparedStatement ps = con.prepareStatement(
                        "INSERT INTO cm_customers (name, floor, agent_login_folders, acd_position_folders, agent_dn_folders, place_folders, rsi_folders, use_vqueue, use_ivr, note) "
                        + "VALUES (?, ?, ?::jsonb, ?::jsonb, ?::jsonb, ?::jsonb, ?::jsonb, ?, ?, ?)",
                        new String[]{"id"});
                ps.setString(1, name);
                ps.setString(2, safe(dto.floor));
                ps.setString(3, alJson);
                ps.setString(4, acdJson);
                ps.setString(5, dnJson);
                ps.setString(6, plJson);
                ps.setString(7, rsiJson);
                ps.setBoolean(8, Boolean.TRUE.equals(dto.useVQueue));
                ps.setBoolean(9, Boolean.TRUE.equals(dto.useIvr));
                ps.setString(10, safe(dto.note));
                return ps;
            }, kh);
            Number k = kh.getKey();
            custId = k != null ? k.longValue() : jdbc.queryForObject("SELECT id FROM cm_customers WHERE name = ?", Long.class, name);
        } else {
            custId = ids.get(0);
            jdbc.update(
                "UPDATE cm_customers SET name = ?, floor = ?, agent_login_folders = ?::jsonb, acd_position_folders = ?::jsonb, "
                + "agent_dn_folders = ?::jsonb, place_folders = ?::jsonb, rsi_folders = ?::jsonb, use_vqueue = ?, use_ivr = ?, note = ?, updated_at = NOW() "
                + "WHERE id = ?",
                name, safe(dto.floor), alJson, acdJson, dnJson, plJson, rsiJson,
                Boolean.TRUE.equals(dto.useVQueue), Boolean.TRUE.equals(dto.useIvr), safe(dto.note), custId);
            jdbc.update("DELETE FROM cm_oxe_presets WHERE customer_id = ?", custId);
        }

        if (dto.oxePresets != null && !dto.oxePresets.isEmpty()) {
            int idx = 0;
            for (OxePresetDto p : dto.oxePresets) {
                if (p == null) continue;
                jdbc.update(
                    "INSERT INTO cm_oxe_presets (customer_id, sort_order, label, entity_no, entity_name, agent_pg, sample_ext, sample_login_id, source, dn_range, cti_range, note) "
                    + "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                    custId, idx++, safe(p.label), safe(p.entityNo), safe(p.entityName), safe(p.agentPg),
                    safe(p.sampleExt), safe(p.sampleLoginId), safe(p.source), safe(p.dnRange), safe(p.ctiRange), safe(p.note));
            }
        }

        invalidateCache();
        return findDtoByName(name);
    }

    @Transactional
    public void updateOptionsFlags(String customerName, boolean applyVQueue, boolean wantVQueue, boolean applyIvr, boolean wantIvr) {
        CustomerDto existing = findDtoByName(customerName);
        if (existing == null) return;
        if (applyVQueue) existing.useVQueue = wantVQueue;
        if (applyIvr) existing.useIvr = wantIvr;
        jdbc.update(
                "UPDATE cm_customers SET use_vqueue = ?, use_ivr = ?, updated_at = NOW() WHERE LOWER(name) = LOWER(?)",
                Boolean.TRUE.equals(existing.useVQueue), Boolean.TRUE.equals(existing.useIvr), existing.name);
        invalidateCache();
    }

    @Transactional
    public boolean deleteByName(String name) {
        if (name == null || name.trim().isEmpty()) return false;
        int n = jdbc.update("DELETE FROM cm_customers WHERE LOWER(name) = LOWER(?)", name.trim());
        invalidateCache();
        return n > 0;
    }

    private static CustomerRecord toRecord(CustomerDto d) {
        CustomerRecord r = new CustomerRecord();
        r.name = d.name;
        r.floor = d.floor;
        r.agentLogin = d.agentLogin;
        r.acdPosition = d.acdPosition;
        r.agentDn = d.agentDn;
        r.place = d.place;
        r.rsi = d.rsi;
        r.useVQueue = d.useVQueue;
        r.useIvr = d.useIvr;
        r.note = d.note;
        return r;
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
        try {
            return mapper.writeValueAsString(list != null ? list : Collections.emptyList());
        } catch (Exception ex) {
            return "[]";
        }
    }

    private static String safe(String s) {
        return s == null ? "" : s;
    }
}
