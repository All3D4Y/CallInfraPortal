package com.gcti.portal.controller;

import com.gcti.portal.config.InternalApiKeyFilter;
import com.gcti.portal.dto.GenesysHolidayDtos.CleanupConfigDto;
import com.gcti.portal.dto.GenesysHolidayDtos.CleanupExecuteRequest;
import com.gcti.portal.dto.GenesysHolidayDtos.CleanupExecuteResponse;
import com.gcti.portal.dto.GenesysHolidayDtos.GenesysHolidaySyncRequest;
import com.gcti.portal.dto.GenesysHolidayDtos.GenesysHolidaySyncResponse;
import com.gcti.portal.dto.GenesysHolidayDtos.GenesysHolidaysResponse;
import com.gcti.portal.dto.GenesysHolidayDtos.InternalCentersResponse;
import com.gcti.portal.dto.GenesysHolidayDtos.StatTableSummaryDto;
import com.gcti.portal.service.GenesysHolidayService;
import java.util.List;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Localhost-only internal REST API consumed by WISE IVR Studio (and sibling tools on 10.62.130.240).
 * Protected by InternalApiKeyFilter (loopback + X-Internal-Api-Key) and Nginx external path block.
 */
@RestController
@RequestMapping("/api/internal")
public class InternalHolidayController {

    private final GenesysHolidayService holidayService;

    public InternalHolidayController(GenesysHolidayService holidayService) {
        this.holidayService = holidayService;
    }

    @GetMapping("/centers")
    public InternalCentersResponse listCenters(
            @RequestParam(name = "ap_only", required = false, defaultValue = "false") boolean apOnly) {
        return holidayService.listCenters(apOnly);
    }

    @GetMapping("/genesys/stat-tables")
    public List<StatTableSummaryDto> listStatTables() throws Exception {
        return holidayService.listStatTables();
    }

    @GetMapping("/genesys/holidays")
    public GenesysHolidaysResponse getHolidays(
            @RequestParam(name = "year", required = false, defaultValue = "all") String year) {
        return holidayService.getHolidays(year);
    }

    @PostMapping("/genesys/holidays/sync")
    public GenesysHolidaySyncResponse syncHolidays(
            @RequestBody GenesysHolidaySyncRequest req,
            @RequestHeader(name = InternalApiKeyFilter.HEADER_ACTOR, required = false) String actor) throws Exception {
        return holidayService.syncHolidays(req, actor);
    }

    @GetMapping("/genesys/holidays/cleanup/config")
    public CleanupConfigDto getCleanupConfig() {
        return holidayService.getCleanupConfig();
    }

    @PutMapping("/genesys/holidays/cleanup/config")
    public CleanupConfigDto saveCleanupConfig(
            @RequestBody CleanupConfigDto req,
            @RequestHeader(name = InternalApiKeyFilter.HEADER_ACTOR, required = false) String actor) {
        return holidayService.saveCleanupConfig(req, actor);
    }

    @PostMapping("/genesys/holidays/cleanup/execute")
    public CleanupExecuteResponse executeCleanup(
            @RequestBody(required = false) CleanupExecuteRequest req,
            @RequestHeader(name = InternalApiKeyFilter.HEADER_ACTOR, required = false) String actor) throws Exception {
        Integer olderThanDays = req != null ? req.olderThanDays : null;
        boolean dryRun = req == null || req.dryRun == null || Boolean.TRUE.equals(req.dryRun);
        return holidayService.executeCleanup(olderThanDays, dryRun, actor);
    }
}
