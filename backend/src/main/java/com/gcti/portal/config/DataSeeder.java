package com.gcti.portal.config;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.gcti.portal.dto.DialPlanDtos.CustomerDto;
import com.gcti.portal.dto.DialPlanDtos.DialPlanDatabaseDto;
import com.gcti.portal.dto.Phase3Dtos.SnapshotFileDto;
import com.gcti.portal.psdk.CustomerCatalogService;
import com.gcti.portal.service.DialPlanService;
import com.gcti.portal.service.SnapshotService;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;

@Component
public class DataSeeder {

    private static final Logger log = LoggerFactory.getLogger(DataSeeder.class);

    private final JdbcTemplate jdbc;
    private final PasswordEncoder passwordEncoder;
    private final PortalProperties portalProps;
    private final CustomerCatalogService customerCatalog;
    private final DialPlanService dialPlanService;
    private final SnapshotService snapshotService;
    private final ObjectMapper mapper;

    public DataSeeder(
            JdbcTemplate jdbc,
            PasswordEncoder passwordEncoder,
            PortalProperties portalProps,
            CustomerCatalogService customerCatalog,
            DialPlanService dialPlanService,
            SnapshotService snapshotService) {
        this.jdbc = jdbc;
        this.passwordEncoder = passwordEncoder;
        this.portalProps = portalProps;
        this.customerCatalog = customerCatalog;
        this.dialPlanService = dialPlanService;
        this.snapshotService = snapshotService;
        this.mapper = new ObjectMapper();
        this.mapper.configure(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES, false);
    }

    @EventListener(ApplicationReadyEvent.class)
    public void seedOnStartup() {
        try {
            seedAdminUser();
            Path seedRoot = resolveSeedDir();
            if (seedRoot == null) {
                log.warn("Seed directory not found (configured={}); skipping JSON seed.", portalProps.getSeedDir());
                return;
            }
            log.info("Checking initial seed data in {}", seedRoot.toAbsolutePath());
            seedCustomers(seedRoot.resolve("cm_customers.json"));
            seedDialPlan(seedRoot.resolve("dialplan_db.json"));
            seedSnapshots(seedRoot.resolve("snapshots"));
        } catch (Exception ex) {
            log.error("Startup seed failed: {}", ex.getMessage(), ex);
        }
    }

    private void seedAdminUser() {
        Integer cnt = jdbc.queryForObject(
                "SELECT COUNT(*) FROM users WHERE username = 'admin'", Integer.class);
        if (cnt != null && cnt > 0) return;

        String hash = passwordEncoder.encode("ucess123!");
        jdbc.update(
                "INSERT INTO users (username, password_hash, display_name, role, is_active) "
                + "VALUES (?, ?, ?, ?, TRUE) ON CONFLICT (username) DO NOTHING",
                "admin", hash, "시스템 관리자", "ADMIN");
        log.info("Seeded default ADMIN user 'admin'");
    }

    private void seedCustomers(Path file) throws Exception {
        Integer cnt = jdbc.queryForObject("SELECT COUNT(*) FROM cm_customers", Integer.class);
        if (cnt != null && cnt > 0) return;
        if (!Files.isRegularFile(file)) {
            log.warn("Seed file missing: {}", file);
            return;
        }
        byte[] bytes = Files.readAllBytes(file);
        String json = stripUtf8Bom(new String(bytes, StandardCharsets.UTF_8));
        List<CustomerDto> customers = mapper.readValue(json, new TypeReference<List<CustomerDto>>() {});
        int inserted = 0;
        for (CustomerDto c : customers) {
            if (c == null || c.name == null || c.name.trim().isEmpty()) continue;
            customerCatalog.upsertCustomer(c);
            inserted++;
        }
        customerCatalog.invalidateCache();
        log.info("Seeded {} CM customers into PostgreSQL.", inserted);
    }

    private void seedDialPlan(Path file) throws Exception {
        Integer cnt = jdbc.queryForObject("SELECT COUNT(*) FROM dialplan_centers", Integer.class);
        if (cnt != null && cnt > 0) return;
        if (!Files.isRegularFile(file)) {
            log.warn("Seed file missing: {}", file);
            return;
        }
        byte[] bytes = Files.readAllBytes(file);
        String json = stripUtf8Bom(new String(bytes, StandardCharsets.UTF_8));
        DialPlanDatabaseDto db = mapper.readValue(json, DialPlanDatabaseDto.class);
        dialPlanService.replaceDatabaseWithoutBackup(db, "seed");
        log.info("Seeded Dial-Plan DB: {} centers, {} PRI, {} Entity, {} IP-IVR, {} GPA, {} DVG, {} PBX, {} MDF.",
                db.centers != null ? db.centers.size() : 0,
                db.priTrunks != null ? db.priTrunks.size() : 0,
                db.entities != null ? db.entities.size() : 0,
                db.ipIvrChannels != null ? db.ipIvrChannels.size() : 0,
                db.gpaBoards != null ? db.gpaBoards.size() : 0,
                db.dvgPrompts != null ? db.dvgPrompts.size() : 0,
                db.pbxHardware != null ? db.pbxHardware.size() : 0,
                db.mdfBlocks != null ? db.mdfBlocks.size() : 0);
    }

    private void seedSnapshots(Path dir) throws Exception {
        if (!Files.isDirectory(dir)) return;
        File[] files = dir.toFile().listFiles((d, name) -> name != null && name.toLowerCase().endsWith(".json"));
        if (files == null || files.length == 0) return;

        int loaded = 0;
        for (File f : files) {
            try {
                String json = stripUtf8Bom(new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8));
                SnapshotFileDto snap = mapper.readValue(json, SnapshotFileDto.class);
                if (snap == null || snap.meta == null || snap.meta.id == null || snap.meta.id.trim().isEmpty()) {
                    continue;
                }
                Integer exists = jdbc.queryForObject(
                        "SELECT COUNT(*) FROM config_snapshots WHERE id = ?",
                        Integer.class, snap.meta.id);
                if (exists != null && exists > 0) continue;

                Date createdAt = parseDate(snap.meta.createdAt);
                snapshotService.persistSnapshotToDb(snap, "seed", createdAt);
                loaded++;
                log.info("Seeded Config Snapshot '{}' ({} records)",
                        snap.meta.id, snap.records != null ? snap.records.size() : 0);
            } catch (Exception ex) {
                log.warn("Failed to seed snapshot {}: {}", f.getName(), ex.getMessage());
            }
        }
        if (loaded > 0) {
            log.info("Total seeded snapshots: {}", loaded);
        }
    }

    private Path resolveSeedDir() {
        String configured = portalProps.getSeedDir();
        String[] candidates = {
            configured,
            "./seed",
            "../seed",
            "/data/call-infra-portal/seed"
        };
        for (String c : candidates) {
            if (c == null || c.trim().isEmpty()) continue;
            Path p = Paths.get(c.trim());
            if (Files.isDirectory(p)) return p;
        }
        return null;
    }

    private static Date parseDate(String raw) {
        if (raw == null || raw.trim().isEmpty()) return null;
        String[] patterns = {"yyyy-MM-dd HH:mm:ss", "yyyy-MM-dd'T'HH:mm:ss", "yyyy-MM-dd"};
        for (String p : patterns) {
            try {
                return new SimpleDateFormat(p).parse(raw.trim());
            } catch (Exception ignored) {}
        }
        return null;
    }

    private static String stripUtf8Bom(String s) {
        if (s != null && !s.isEmpty() && s.charAt(0) == '\uFEFF') {
            return s.substring(1);
        }
        return s;
    }
}
