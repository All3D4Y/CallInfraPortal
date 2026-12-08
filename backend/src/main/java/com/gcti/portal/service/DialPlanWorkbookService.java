package com.gcti.portal.service;

import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.gcti.portal.dto.DialPlanDtos.CustomerDto;
import com.gcti.portal.dto.DialPlanDtos.DialPlanCenterDto;
import com.gcti.portal.dto.DialPlanDtos.DialPlanDatabaseDto;
import com.gcti.portal.dto.DialPlanDtos.DialPlanLineDto;
import com.gcti.portal.dto.DialPlanDtos.DvgPromptRowDto;
import com.gcti.portal.dto.DialPlanDtos.EntityMasterRowDto;
import com.gcti.portal.dto.DialPlanDtos.GpaBoardRowDto;
import com.gcti.portal.dto.DialPlanDtos.ImportDialPlanResponse;
import com.gcti.portal.dto.DialPlanDtos.IpIvrChannelRowDto;
import com.gcti.portal.dto.DialPlanDtos.MdfBlockRowDto;
import com.gcti.portal.dto.DialPlanDtos.PbxHardwareRowDto;
import com.gcti.portal.dto.DialPlanDtos.PriTrunkRowDto;
import com.gcti.portal.psdk.CustomerCatalogService;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.CharBuffer;
import java.nio.charset.Charset;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.apache.poi.ss.usermodel.BorderStyle;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.CellStyle;
import org.apache.poi.ss.usermodel.DataFormatter;
import org.apache.poi.ss.usermodel.FillPatternType;
import org.apache.poi.ss.usermodel.Font;
import org.apache.poi.ss.usermodel.FormulaEvaluator;
import org.apache.poi.ss.usermodel.HorizontalAlignment;
import org.apache.poi.ss.usermodel.IndexedColors;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.ss.usermodel.VerticalAlignment;
import org.apache.poi.ss.usermodel.Workbook;
import org.apache.poi.ss.usermodel.WorkbookFactory;
import org.apache.poi.ss.util.CellRangeAddress;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.springframework.stereotype.Service;

@Service
public class DialPlanWorkbookService {

    public static final String[] DIAL_PLAN_HEADERS = {
        "상태", "위치", "프로젝트(콜센터)", "(세부업무)", "대표번호", "통신사",
        "대표번호 명의", "착신번호", "인입 RSI", "IVR (PDS) 채널", "IVR-Fw Pilot",
        "상담연결 RSI", "Agent Pilot", "Agent Queue", "Agent PG",
        "Phone 내선", "Login-ID", "Call Type", "Entity NO", "Trunk 그룹 NO",
        "테스트 IVR DN", "Config연동", "VQueue", "IVR사용", "비고",
        "구_IVR_RSI", "구_IVR_Pilot", "구_IVR_Queue", "구_IVR_PG", "구_RSI특징", "AP URL",
        "Profile 내선", "Profile CTI"
    };

    private static final int[] DIAL_PLAN_WIDTHS = {
        9, 10, 24, 18, 16, 10,
        16, 16, 16, 14, 14,
        16, 14, 14, 12,
        16, 16, 16, 14, 12,
        14, 18, 9, 9, 28,
        14, 14, 14, 14, 20, 32,
        14, 14
    };

    private static final String[] PRI_HEADERS = {
        "실장 보드", "Logical", "TG 신규", "상태", "사용센터", "트렁크 그룹이름",
        "할당 DID 대역", "사업자", "DID/DOD", "가입자번호", "중계번호", "개통", "비고"
    };
    private static final int[] PRI_WIDTHS = {12, 10, 10, 10, 22, 22, 20, 10, 10, 16, 16, 12, 24};

    private static final String[] ENTITY_HEADERS = {"Entity", "엔티티명", "Disc.Num", "비고"};
    private static final int[] ENTITY_WIDTHS = {10, 28, 14, 30};

    private static final String[] IP_IVR_HEADERS = {"장비명", "신규 IVR DN", "채널 수", "센터", "비고"};
    private static final int[] IP_IVR_WIDTHS = {18, 16, 10, 24, 30};

    private static final String[] GPA_HEADERS = {"GPA 보드 위치", "잔여시간 정보", "비고"};
    private static final int[] GPA_WIDTHS = {22, 24, 36};

    private static final String[] DVG_HEADERS = {"대역", "구분", "세부", "내용", "D.V.G", "시간(Sec)", "보드", "비고"};
    private static final int[] DVG_WIDTHS = {12, 14, 14, 34, 12, 12, 12, 24};

    private static final String[] PBX_HW_HEADERS = {"PBX SET", "실장 보드", "보드명", "IP정보", "MAC 정보", "비고"};
    private static final int[] PBX_HW_WIDTHS = {14, 14, 18, 18, 22, 28};

    private static final Pattern RX_TEST_KW = Pattern.compile("(테스트|test)", Pattern.CASE_INSENSITIVE);

    private static final Map<String, String> EXCEL_TO_CM_ALIASES = new LinkedHashMap<>();
    static {
        EXCEL_TO_CM_ALIASES.put("더본코리아", "더본");
        EXCEL_TO_CM_ALIASES.put("유세스파트너스", "유세스");
        EXCEL_TO_CM_ALIASES.put("ktds", "KTDS");
    }

    private final CustomerCatalogService customerCatalog;
    private final ObjectMapper mapper;

    public DialPlanWorkbookService(CustomerCatalogService customerCatalog) {
        this.customerCatalog = customerCatalog;
        this.mapper = new ObjectMapper();
        this.mapper.configure(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES, false);
    }

    public byte[] exportXlsx(DialPlanDatabaseDto db) throws Exception {
        if (db == null) db = new DialPlanDatabaseDto();

        try (XSSFWorkbook wb = new XSSFWorkbook();
             ByteArrayOutputStream out = new ByteArrayOutputStream()) {

            CellStyle headerStyle = createHeaderStyle(wb);
            CellStyle cellStyle = createDataStyle(wb, false);
            CellStyle closedCenterStyle = createCenterGroupStyle(wb, true);
            CellStyle activeCenterStyle = createCenterGroupStyle(wb, false);

            List<DialPlanCenterDto> activeAndTest = new ArrayList<>();
            List<DialPlanCenterDto> closed = new ArrayList<>();
            if (db.centers != null) {
                for (DialPlanCenterDto c : db.centers) {
                    if ("closed".equalsIgnoreCase(safe(c.status))) {
                        closed.add(c);
                    } else {
                        activeAndTest.add(c);
                    }
                }
            }

            writeDialPlanSheet(wb, "Dial-Plan (운영·테스트)", activeAndTest, headerStyle, cellStyle, activeCenterStyle);
            writeDialPlanSheet(wb, "업무종료 (종료센터)", closed, headerStyle, cellStyle, closedCenterStyle);
            writePriSheet(wb, db.priTrunks, headerStyle, cellStyle);
            writeEntitySheet(wb, db.entities, headerStyle, cellStyle);
            writeIpIvrSheet(wb, db.ipIvrChannels, headerStyle, cellStyle);
            writeGpaSheet(wb, db.gpaBoards, headerStyle, cellStyle);
            writeDvgSheet(wb, db.dvgPrompts, headerStyle, cellStyle);
            writePbxHardwareSheet(wb, db.pbxHardware, headerStyle, cellStyle);
            writeMdfSheet(wb, db.mdfBlocks, headerStyle, cellStyle);

            wb.write(out);
            return out.toByteArray();
        }
    }

    public byte[] exportCsv(DialPlanDatabaseDto db) {
        StringBuilder sb = new StringBuilder();
        sb.append('\uFEFF');
        appendCsvRow(sb, Arrays.asList(DIAL_PLAN_HEADERS));

        if (db != null && db.centers != null) {
            for (DialPlanCenterDto c : db.centers) {
                List<DialPlanLineDto> lines = (c.lines != null && !c.lines.isEmpty())
                        ? c.lines
                        : Arrays.asList(new DialPlanLineDto());
                String stLabel = statusToKorean(c.status);
                for (int i = 0; i < lines.size(); i++) {
                    DialPlanLineDto ln = lines.get(i);
                    List<String> cols = buildDialPlanRowValues(c, ln, stLabel);
                    appendCsvRow(sb, cols);
                }
            }
        }
        return sb.toString().getBytes(StandardCharsets.UTF_8);
    }

    public ImportDialPlanResponse importXlsx(InputStream in, String fileName, boolean reconcileWithCm) throws Exception {
        DialPlanDatabaseDto db = new DialPlanDatabaseDto();
        db.sourceFile = safe(fileName);
        int sheetCount = 0;

        try (Workbook wb = WorkbookFactory.create(in)) {
            sheetCount = wb.getNumberOfSheets();
            DataFormatter fmt = new DataFormatter(Locale.KOREA);
            FormulaEvaluator eval = wb.getCreationHelper().createFormulaEvaluator();

            boolean isRoundtrip = false;
            for (int i = 0; i < sheetCount; i++) {
                String sn = safe(wb.getSheetName(i));
                if ("Dial-Plan (운영·테스트)".equalsIgnoreCase(sn)
                        || "Entity마스터".equalsIgnoreCase(sn)
                        || "D.V.G멘트".equalsIgnoreCase(sn)) {
                    isRoundtrip = true;
                    break;
                }
            }

            for (int i = 0; i < sheetCount; i++) {
                Sheet sheet = wb.getSheetAt(i);
                String sn = safe(sheet.getSheetName());
                List<List<String>> rows = readSheetAsGrid(sheet, fmt, eval);
                if (rows.isEmpty()) continue;

                String snLower = sn.toLowerCase(Locale.ROOT);
                if (snLower.startsWith("dial-plan")) {
                    parseDialPlanRows(rows, "active", sn, db.centers);
                } else if (sn.contains("종료")) {
                    parseDialPlanRows(rows, "closed", sn, db.centers);
                } else if (snLower.contains("pri")) {
                    parsePriRows(rows, db.priTrunks);
                } else if ("Sheet2".equalsIgnoreCase(sn) || snLower.contains("entity")) {
                    parseEntityRows(rows, db.entities);
                } else if (snLower.contains("ip ivr") || snLower.contains("ip_ivr")) {
                    parseIpIvrRows(rows, db.ipIvrChannels);
                } else if (snLower.contains("gpa")) {
                    parseGpaRows(rows, db.gpaBoards);
                } else if (sn.contains("멘트") || snLower.contains("dvg")) {
                    parseDvgRows(rows, db.dvgPrompts);
                } else if (sn.contains("IP정보") || sn.contains("IP_정보") || snLower.contains("pbx")) {
                    parsePbxHardwareRows(rows, db.pbxHardware);
                } else if (snLower.contains("mdf")) {
                    parseMdfRows(rows, db.mdfBlocks);
                }
            }

            List<CustomerDto> cmCustomers = customerCatalog.loadAllDtos();
            int matchedCm = 0;
            if (!isRoundtrip && reconcileWithCm && cmCustomers != null && !cmCustomers.isEmpty()) {
                matchedCm = reconcileWithCmCustomers(db, cmCustomers);
            } else {
                for (DialPlanCenterDto c : db.centers) {
                    if (safe(c.id).isEmpty()) {
                        c.id = DialPlanService.buildCenterId(c.project, db.centers);
                    }
                    if (safe(c.cmCustomerName).isEmpty() && cmCustomers != null) {
                        CustomerDto hit = findCustomerMatch(c.project, cmCustomers);
                        if (hit != null) {
                            c.cmCustomerName = hit.name;
                            matchedCm++;
                        }
                    }
                }
            }

            inferCenterFlags(db);
            int activeCnt = 0, testCnt = 0, closedCnt = 0;
            for (DialPlanCenterDto c : db.centers) {
                if ("closed".equalsIgnoreCase(c.status)) closedCnt++;
                else if ("test".equalsIgnoreCase(c.status)) testCnt++;
                else activeCnt++;
            }

            ImportDialPlanResponse resp = new ImportDialPlanResponse();
            resp.ok = true;
            resp.database = db;
            resp.summary = String.format(Locale.ROOT,
                    "시트 %d개 파싱 완료 -> 센터 %d개 (운영 %d, 테스트 %d, 종료 %d, Config연결 %d), PRI %d건, Entity %d건, IP IVR %d건, GPA %d건, 멘트 %d건, PBX보드 %d건, MDF %d행",
                    sheetCount, db.centers.size(), activeCnt, testCnt, closedCnt, matchedCm,
                    db.priTrunks.size(), db.entities.size(), db.ipIvrChannels.size(),
                    db.gpaBoards.size(), db.dvgPrompts.size(), db.pbxHardware.size(), db.mdfBlocks.size());
            return resp;
        }
    }

    public ImportDialPlanResponse importCsv(InputStream in, String fileName) throws Exception {
        byte[] bytes = readAllBytes(in);
        String text = decodeUtf8OrMs949(bytes);
        List<List<String>> rows = parseCsvText(text);

        DialPlanDatabaseDto db = new DialPlanDatabaseDto();
        db.sourceFile = safe(fileName);
        parseDialPlanRows(rows, "active", "CSV", db.centers);
        List<CustomerDto> cmCustomers = customerCatalog.loadAllDtos();
        for (DialPlanCenterDto c : db.centers) {
            if (safe(c.id).isEmpty()) c.id = DialPlanService.buildCenterId(c.project, db.centers);
            if (safe(c.cmCustomerName).isEmpty() && cmCustomers != null) {
                CustomerDto hit = findCustomerMatch(c.project, cmCustomers);
                if (hit != null) c.cmCustomerName = hit.name;
            }
        }
        inferCenterFlags(db);

        ImportDialPlanResponse resp = new ImportDialPlanResponse();
        resp.ok = true;
        resp.database = db;
        resp.summary = String.format(Locale.ROOT, "CSV %d행 파싱 완료 -> 센터 %d개", rows.size(), db.centers.size());
        return resp;
    }

    public ImportDialPlanResponse importJson(InputStream in, String fileName) throws Exception {
        DialPlanDatabaseDto db = mapper.readValue(in, DialPlanDatabaseDto.class);
        if (db == null) throw new IllegalArgumentException("JSON 데이터가 비어 있습니다.");
        db.sourceFile = safe(fileName);
        if (db.centers == null) db.centers = new ArrayList<>();
        if (db.priTrunks == null) db.priTrunks = new ArrayList<>();
        if (db.entities == null) db.entities = new ArrayList<>();
        if (db.ipIvrChannels == null) db.ipIvrChannels = new ArrayList<>();
        if (db.gpaBoards == null) db.gpaBoards = new ArrayList<>();
        if (db.dvgPrompts == null) db.dvgPrompts = new ArrayList<>();
        if (db.pbxHardware == null) db.pbxHardware = new ArrayList<>();
        if (db.mdfBlocks == null) db.mdfBlocks = new ArrayList<>();
        for (DialPlanCenterDto c : db.centers) {
            if (c.lines == null) c.lines = new ArrayList<>();
            if (safe(c.id).isEmpty()) c.id = DialPlanService.buildCenterId(c.project, db.centers);
        }
        inferCenterFlags(db);

        ImportDialPlanResponse resp = new ImportDialPlanResponse();
        resp.ok = true;
        resp.database = db;
        resp.summary = String.format(Locale.ROOT,
                "JSON 가져오기 완료 -> 센터 %d개, PRI %d건, Entity %d건, IP IVR %d건, GPA %d건, 멘트 %d건, PBX %d건, MDF %d행",
                db.centers.size(), db.priTrunks.size(), db.entities.size(), db.ipIvrChannels.size(),
                db.gpaBoards.size(), db.dvgPrompts.size(), db.pbxHardware.size(), db.mdfBlocks.size());
        return resp;
    }

    private void writeDialPlanSheet(XSSFWorkbook wb, String sheetName, List<DialPlanCenterDto> centers,
                                    CellStyle headerStyle, CellStyle cellStyle, CellStyle centerGroupStyle) {
        Sheet sheet = wb.createSheet(sheetName);
        sheet.createFreezePane(3, 1);
        writeHeaderRow(sheet, DIAL_PLAN_HEADERS, DIAL_PLAN_WIDTHS, headerStyle);

        int[] centerCols = {0, 1, 2, 21, 22, 23, 30, 31, 32};
        int rIdx = 1;
        for (DialPlanCenterDto c : centers) {
            List<DialPlanLineDto> lines = (c.lines != null && !c.lines.isEmpty())
                    ? c.lines
                    : Arrays.asList(new DialPlanLineDto());
            int startRow = rIdx;
            String stKor = statusToKorean(c.status);

            for (int i = 0; i < lines.size(); i++) {
                Row row = sheet.createRow(rIdx++);
                row.setHeightInPoints(20f);
                List<String> vals = buildDialPlanRowValues(c, lines.get(i), stKor);
                for (int col = 0; col < DIAL_PLAN_HEADERS.length; col++) {
                    Cell cell = row.createCell(col);
                    boolean isCenterCol = (col == 0 || col == 1 || col == 2 || col == 21 || col == 22 || col == 23 || col == 30 || col == 31 || col == 32);
                    cell.setCellValue(i > 0 && isCenterCol ? "" : vals.get(col));
                    cell.setCellStyle(isCenterCol ? centerGroupStyle : cellStyle);
                }
            }
            int endRow = rIdx - 1;
            if (endRow > startRow) {
                for (int cc : centerCols) {
                    sheet.addMergedRegion(new CellRangeAddress(startRow, endRow, cc, cc));
                }
            }
        }
    }

    private List<String> buildDialPlanRowValues(DialPlanCenterDto c, DialPlanLineDto ln, String stKor) {
        return Arrays.asList(
                stKor,
                safe(c.location),
                safe(c.project),
                safe(ln.subTask),
                safe(ln.mainNumber),
                safe(ln.carrier),
                safe(ln.ownerName),
                safe(ln.incomingNumber),
                safe(ln.inboundRsi),
                safe(ln.ivrPdsChannel),
                safe(ln.ivrFwPilot),
                safe(ln.agentTransferRsi),
                safe(ln.agentPilot),
                safe(ln.agentQueue),
                safe(ln.agentPg),
                safe(ln.phoneExt),
                safe(ln.loginId),
                safe(ln.callType),
                safe(ln.entityNo),
                safe(ln.trunkGroupNo),
                safe(ln.testIvrDn),
                safe(c.cmCustomerName),
                c.useVQueue ? "O" : "",
                c.useIvr ? "O" : "",
                safe(ln.note),
                safe(ln.legacyIvrRsi),
                safe(ln.legacyIvrPilot),
                safe(ln.legacyIvrQueue),
                safe(ln.legacyIvrPg),
                safe(ln.legacyRsiNote),
                safe(c.apUrl),
                safe(c.profileExt),
                safe(c.profileLogin)
        );
    }

    private void writePriSheet(XSSFWorkbook wb, List<PriTrunkRowDto> rows, CellStyle headerStyle, CellStyle cellStyle) {
        Sheet sheet = wb.createSheet("PRI현황");
        sheet.createFreezePane(0, 1);
        writeHeaderRow(sheet, PRI_HEADERS, PRI_WIDTHS, headerStyle);
        if (rows == null) return;
        int r = 1;
        for (PriTrunkRowDto item : rows) {
            writeTextRow(sheet.createRow(r++), cellStyle,
                    item.boardSlot, item.logical, item.tgNew, item.status, item.centerName,
                    item.trunkGroupName, item.didRange, item.carrier, item.didDod,
                    item.subscriberNo, item.relayNo, item.openedDate, item.note);
        }
    }

    private void writeEntitySheet(XSSFWorkbook wb, List<EntityMasterRowDto> rows, CellStyle headerStyle, CellStyle cellStyle) {
        Sheet sheet = wb.createSheet("Entity마스터");
        sheet.createFreezePane(0, 1);
        writeHeaderRow(sheet, ENTITY_HEADERS, ENTITY_WIDTHS, headerStyle);
        if (rows == null) return;
        int r = 1;
        for (EntityMasterRowDto item : rows) {
            writeTextRow(sheet.createRow(r++), cellStyle,
                    item.entityNo, item.entityName, item.discNum, item.note);
        }
    }

    private void writeIpIvrSheet(XSSFWorkbook wb, List<IpIvrChannelRowDto> rows, CellStyle headerStyle, CellStyle cellStyle) {
        Sheet sheet = wb.createSheet("IP_IVR");
        sheet.createFreezePane(0, 1);
        writeHeaderRow(sheet, IP_IVR_HEADERS, IP_IVR_WIDTHS, headerStyle);
        if (rows == null) return;
        int r = 1;
        for (IpIvrChannelRowDto item : rows) {
            writeTextRow(sheet.createRow(r++), cellStyle,
                    item.deviceName, item.ivrDn, item.channelCount, item.centerName, item.note);
        }
    }

    private void writeGpaSheet(XSSFWorkbook wb, List<GpaBoardRowDto> rows, CellStyle headerStyle, CellStyle cellStyle) {
        Sheet sheet = wb.createSheet("GPA시간");
        sheet.createFreezePane(0, 1);
        writeHeaderRow(sheet, GPA_HEADERS, GPA_WIDTHS, headerStyle);
        if (rows == null) return;
        int r = 1;
        for (GpaBoardRowDto item : rows) {
            writeTextRow(sheet.createRow(r++), cellStyle,
                    item.boardLocation, item.remainingTime, item.note);
        }
    }

    private void writeDvgSheet(XSSFWorkbook wb, List<DvgPromptRowDto> rows, CellStyle headerStyle, CellStyle cellStyle) {
        Sheet sheet = wb.createSheet("D.V.G멘트");
        sheet.createFreezePane(0, 1);
        writeHeaderRow(sheet, DVG_HEADERS, DVG_WIDTHS, headerStyle);
        if (rows == null) return;
        int r = 1;
        for (DvgPromptRowDto item : rows) {
            writeTextRow(sheet.createRow(r++), cellStyle,
                    item.band, item.category, item.subCategory, item.content,
                    item.dvgNo, item.durationSec, item.board, item.note);
        }
    }

    private void writePbxHardwareSheet(XSSFWorkbook wb, List<PbxHardwareRowDto> rows, CellStyle headerStyle, CellStyle cellStyle) {
        Sheet sheet = wb.createSheet("PBX_IP정보");
        sheet.createFreezePane(0, 1);
        writeHeaderRow(sheet, PBX_HW_HEADERS, PBX_HW_WIDTHS, headerStyle);
        if (rows == null) return;
        int r = 1;
        for (PbxHardwareRowDto item : rows) {
            writeTextRow(sheet.createRow(r++), cellStyle,
                    item.pbxSet, item.boardSlot, item.boardName, item.ipAddress, item.macAddress, item.note);
        }
    }

    private void writeMdfSheet(XSSFWorkbook wb, List<MdfBlockRowDto> rows, CellStyle headerStyle, CellStyle cellStyle) {
        Sheet sheet = wb.createSheet("MDF블록");
        sheet.createFreezePane(0, 1);
        int maxCells = 1;
        if (rows != null) {
            for (MdfBlockRowDto b : rows) {
                if (b.cells != null && b.cells.size() > maxCells) {
                    maxCells = b.cells.size();
                }
            }
        }
        String[] headers = new String[2 + maxCells];
        int[] widths = new int[2 + maxCells];
        headers[0] = "구분 섹션";
        widths[0] = 20;
        headers[1] = "행번호";
        widths[1] = 10;
        for (int i = 0; i < maxCells; i++) {
            headers[2 + i] = "C" + i;
            widths[2 + i] = 16;
        }
        writeHeaderRow(sheet, headers, widths, headerStyle);
        if (rows == null) return;
        int r = 1;
        for (MdfBlockRowDto item : rows) {
            Row row = sheet.createRow(r++);
            Cell c0 = row.createCell(0);
            c0.setCellValue(safe(item.section));
            c0.setCellStyle(cellStyle);
            Cell c1 = row.createCell(1);
            c1.setCellValue(String.valueOf(item.rowIndex));
            c1.setCellStyle(cellStyle);
            for (int i = 0; i < maxCells; i++) {
                Cell cx = row.createCell(2 + i);
                cx.setCellValue(item.cells != null && i < item.cells.size() ? safe(item.cells.get(i)) : "");
                cx.setCellStyle(cellStyle);
            }
        }
    }

    private void parseDialPlanRows(List<List<String>> rows, String defaultStatus, String sourceSheet, List<DialPlanCenterDto> target) {
        int headerRow = findHeaderRow(rows, "프로젝트", "대표번호", "착신번호", "Phone", "세부업무");
        Map<String, Integer> colMap = buildHeaderMap(headerRow >= 0 ? rows.get(headerRow) : null);
        int start = headerRow >= 0 ? headerRow + 1 : 0;

        DialPlanCenterDto current = null;
        for (int r = start; r < rows.size(); r++) {
            List<String> row = rows.get(r);
            if (isBlankRow(row)) {
                current = null;
                continue;
            }
            if (isSubHeaderRow(row)) continue;

            String stRaw = col(row, colMap, "상태", -1);
            String loc = col(row, colMap, "위치", colMap.isEmpty() ? 0 : -1);
            String proj = firstNonEmpty(
                    col(row, colMap, "프로젝트(콜센터)", colMap.isEmpty() ? 1 : -1),
                    col(row, colMap, "프로젝트", -1),
                    col(row, colMap, "센터명", -1));
            String sub = firstNonEmpty(
                    col(row, colMap, "(세부업무)", -1),
                    col(row, colMap, "세부업무", colMap.isEmpty() ? 2 : -1));

            String status = stRaw.isEmpty() ? defaultStatus : normalizeStatus(stRaw, proj);
            if ("active".equals(status) && RX_TEST_KW.matcher(proj).find()) {
                status = "test";
            }

            if (!proj.isEmpty()) {
                DialPlanCenterDto match = null;
                for (DialPlanCenterDto c : target) {
                    if (proj.equalsIgnoreCase(safe(c.project)) && status.equalsIgnoreCase(safe(c.status))) {
                        match = c;
                        break;
                    }
                }
                if (match == null) {
                    match = new DialPlanCenterDto();
                    match.id = DialPlanService.buildCenterId(proj, target);
                    match.status = status;
                    match.location = loc;
                    match.project = proj;
                    match.cmCustomerName = firstNonEmpty(col(row, colMap, "Config연동", -1), col(row, colMap, "CM연동", -1));
                    match.apUrl = col(row, colMap, "AP URL", -1);
                    match.profileExt = col(row, colMap, "Profile 내선", -1);
                    match.profileLogin = col(row, colMap, "Profile CTI", -1);
                    match.useVQueue = parseBoolLoose(col(row, colMap, "VQueue", -1));
                    match.useIvr = parseBoolLoose(col(row, colMap, "IVR사용", -1));
                    match.sourceSheet = sourceSheet;
                    target.add(match);
                } else {
                    if (safe(match.location).isEmpty() && !loc.isEmpty()) match.location = loc;
                    String ap = col(row, colMap, "AP URL", -1);
                    if (safe(match.apUrl).isEmpty() && !ap.isEmpty()) match.apUrl = ap;
                    String cm = firstNonEmpty(col(row, colMap, "Config연동", -1), col(row, colMap, "CM연동", -1));
                    if (safe(match.cmCustomerName).isEmpty() && !cm.isEmpty()) match.cmCustomerName = cm;
                    String pe = col(row, colMap, "Profile 내선", -1);
                    if (safe(match.profileExt).isEmpty() && !pe.isEmpty()) match.profileExt = pe;
                    String pl = col(row, colMap, "Profile CTI", -1);
                    if (safe(match.profileLogin).isEmpty() && !pl.isEmpty()) match.profileLogin = pl;
                }
                current = match;
            } else if (current == null) {
                continue;
            }

            DialPlanLineDto ln = new DialPlanLineDto();
            ln.subTask = sub;
            ln.mainNumber = col(row, colMap, "대표번호", colMap.isEmpty() ? 3 : -1);
            ln.carrier = col(row, colMap, "통신사", colMap.isEmpty() ? 4 : -1);
            ln.ownerName = col(row, colMap, "대표번호 명의", colMap.isEmpty() ? 5 : -1);
            ln.incomingNumber = col(row, colMap, "착신번호", colMap.isEmpty() ? 6 : -1);
            ln.inboundRsi = col(row, colMap, "인입 RSI", colMap.isEmpty() ? 7 : -1);
            ln.ivrPdsChannel = firstNonEmpty(col(row, colMap, "IVR (PDS) 채널", -1), col(row, colMap, "IVR 채널", colMap.isEmpty() ? 8 : -1));
            ln.ivrFwPilot = col(row, colMap, "IVR-Fw Pilot", colMap.isEmpty() ? 9 : -1);
            ln.agentTransferRsi = col(row, colMap, "상담연결 RSI", colMap.isEmpty() ? 10 : -1);
            ln.agentPilot = col(row, colMap, "Agent Pilot", colMap.isEmpty() ? 11 : -1);
            ln.agentQueue = col(row, colMap, "Agent Queue", colMap.isEmpty() ? 12 : -1);
            ln.agentPg = col(row, colMap, "Agent PG", colMap.isEmpty() ? 13 : -1);
            ln.phoneExt = col(row, colMap, "Phone 내선", colMap.isEmpty() ? 14 : -1);
            ln.loginId = col(row, colMap, "Login-ID", colMap.isEmpty() ? 15 : -1);
            ln.callType = col(row, colMap, "Call Type", colMap.isEmpty() ? 16 : -1);
            ln.entityNo = col(row, colMap, "Entity NO", colMap.isEmpty() ? 17 : -1);
            ln.trunkGroupNo = col(row, colMap, "Trunk 그룹 NO", colMap.isEmpty() ? 18 : -1);
            ln.testIvrDn = col(row, colMap, "테스트 IVR DN", colMap.isEmpty() ? 19 : -1);
            ln.note = col(row, colMap, "비고", colMap.isEmpty() ? 20 : -1);
            ln.legacyIvrRsi = col(row, colMap, "구_IVR_RSI", -1);
            ln.legacyIvrPilot = col(row, colMap, "구_IVR_Pilot", -1);
            ln.legacyIvrQueue = col(row, colMap, "구_IVR_Queue", -1);
            ln.legacyIvrPg = col(row, colMap, "구_IVR_PG", -1);
            ln.legacyRsiNote = col(row, colMap, "구_RSI특징", -1);

            if (!isLineCompletelyBlank(ln)) {
                current.lines.add(ln);
            }
        }
    }

    private void parsePriRows(List<List<String>> rows, List<PriTrunkRowDto> target) {
        int headerRow = findHeaderRow(rows, "실장", "Logical", "트렁크", "DID");
        Map<String, Integer> map = buildHeaderMap(headerRow >= 0 ? rows.get(headerRow) : null);
        int start = headerRow >= 0 ? headerRow + 1 : 0;
        for (int r = start; r < rows.size(); r++) {
            List<String> row = rows.get(r);
            if (isBlankRow(row)) continue;
            PriTrunkRowDto item = new PriTrunkRowDto();
            item.boardSlot = col(row, map, "실장 보드", 0);
            item.logical = col(row, map, "Logical", 1);
            item.tgNew = firstNonEmpty(col(row, map, "TG 신규", 2), col(row, map, "TG", -1));
            item.status = col(row, map, "상태", 3);
            item.centerName = firstNonEmpty(col(row, map, "사용센터", 4), col(row, map, "센터", -1));
            item.trunkGroupName = col(row, map, "트렁크 그룹이름", 5);
            item.didRange = col(row, map, "할당 DID 대역", 6);
            item.carrier = col(row, map, "사업자", 7);
            item.didDod = col(row, map, "DID/DOD", 8);
            item.subscriberNo = col(row, map, "가입자번호", 9);
            item.relayNo = col(row, map, "중계번호", 10);
            item.openedDate = col(row, map, "개통", 11);
            item.note = col(row, map, "비고", 12);
            target.add(item);
        }
    }

    private void parseEntityRows(List<List<String>> rows, List<EntityMasterRowDto> target) {
        int headerRow = findHeaderRow(rows, "Entity", "엔티티명", "Disc");
        Map<String, Integer> map = buildHeaderMap(headerRow >= 0 ? rows.get(headerRow) : null);
        int start = headerRow >= 0 ? headerRow + 1 : 0;
        for (int r = start; r < rows.size(); r++) {
            List<String> row = rows.get(r);
            if (isBlankRow(row)) continue;
            EntityMasterRowDto item = new EntityMasterRowDto();
            item.entityNo = col(row, map, "Entity", 0);
            item.entityName = col(row, map, "엔티티명", 1);
            item.discNum = col(row, map, "Disc.Num", 2);
            item.note = col(row, map, "비고", 3);
            if (!item.entityNo.isEmpty() || !item.entityName.isEmpty()) target.add(item);
        }
    }

    private void parseIpIvrRows(List<List<String>> rows, List<IpIvrChannelRowDto> target) {
        int headerRow = findHeaderRow(rows, "장비명", "IVR", "채널", "센터");
        Map<String, Integer> map = buildHeaderMap(headerRow >= 0 ? rows.get(headerRow) : null);
        int start = headerRow >= 0 ? headerRow + 1 : 0;
        for (int r = start; r < rows.size(); r++) {
            List<String> row = rows.get(r);
            if (isBlankRow(row)) continue;
            IpIvrChannelRowDto item = new IpIvrChannelRowDto();
            item.deviceName = col(row, map, "장비명", 0);
            item.ivrDn = firstNonEmpty(col(row, map, "신규 IVR DN", 1), col(row, map, "IVR DN", -1));
            item.channelCount = col(row, map, "채널 수", 2);
            item.centerName = col(row, map, "센터", 3);
            item.note = col(row, map, "비고", 4);
            if (!item.deviceName.isEmpty() || !item.ivrDn.isEmpty()) target.add(item);
        }
    }

    private void parseGpaRows(List<List<String>> rows, List<GpaBoardRowDto> target) {
        int headerRow = findHeaderRow(rows, "GPA", "보드", "잔여시간");
        Map<String, Integer> map = buildHeaderMap(headerRow >= 0 ? rows.get(headerRow) : null);
        int start = headerRow >= 0 ? headerRow + 1 : 0;
        for (int r = start; r < rows.size(); r++) {
            List<String> row = rows.get(r);
            if (isBlankRow(row)) continue;
            GpaBoardRowDto item = new GpaBoardRowDto();
            item.boardLocation = col(row, map, "GPA 보드 위치", 0);
            item.remainingTime = col(row, map, "잔여시간 정보", 1);
            item.note = col(row, map, "비고", 2);
            if (!item.boardLocation.isEmpty() || !item.remainingTime.isEmpty()) target.add(item);
        }
    }

    private void parseDvgRows(List<List<String>> rows, List<DvgPromptRowDto> target) {
        int headerRow = findHeaderRow(rows, "대역", "내용", "D.V.G");
        Map<String, Integer> map = buildHeaderMap(headerRow >= 0 ? rows.get(headerRow) : null);
        int start = headerRow >= 0 ? headerRow + 1 : 0;
        for (int r = start; r < rows.size(); r++) {
            List<String> row = rows.get(r);
            if (isBlankRow(row)) continue;
            DvgPromptRowDto item = new DvgPromptRowDto();
            item.band = col(row, map, "대역", 0);
            item.category = col(row, map, "구분", 1);
            item.subCategory = col(row, map, "세부", 2);
            item.content = col(row, map, "내용", 3);
            item.dvgNo = col(row, map, "D.V.G", 4);
            item.durationSec = col(row, map, "시간(Sec)", 5);
            item.board = col(row, map, "보드", 6);
            item.note = col(row, map, "비고", 7);
            if (!item.dvgNo.isEmpty() || !item.content.isEmpty()) target.add(item);
        }
    }

    private void parsePbxHardwareRows(List<List<String>> rows, List<PbxHardwareRowDto> target) {
        int headerRow = findHeaderRow(rows, "PBX", "보드", "IP", "MAC");
        Map<String, Integer> map = buildHeaderMap(headerRow >= 0 ? rows.get(headerRow) : null);
        int start = headerRow >= 0 ? headerRow + 1 : 0;
        for (int r = start; r < rows.size(); r++) {
            List<String> row = rows.get(r);
            if (isBlankRow(row)) continue;
            PbxHardwareRowDto item = new PbxHardwareRowDto();
            item.pbxSet = col(row, map, "PBX SET", 0);
            item.boardSlot = col(row, map, "실장 보드", 1);
            item.boardName = col(row, map, "보드명", 2);
            item.ipAddress = col(row, map, "IP정보", 3);
            item.macAddress = col(row, map, "MAC 정보", 4);
            item.note = col(row, map, "비고", 5);
            if (!item.boardSlot.isEmpty() || !item.ipAddress.isEmpty() || !item.boardName.isEmpty()) target.add(item);
        }
    }

    private void parseMdfRows(List<List<String>> rows, List<MdfBlockRowDto> target) {
        int headerRow = findHeaderRow(rows, "구분 섹션", "행번호", "C0");
        boolean isRoundtrip = headerRow >= 0 && buildHeaderMap(rows.get(headerRow)).containsKey("구분 섹션");
        int start = isRoundtrip ? headerRow + 1 : 0;
        String currentSec = "";
        for (int r = start; r < rows.size(); r++) {
            List<String> row = rows.get(r);
            if (isBlankRow(row)) continue;
            MdfBlockRowDto item = new MdfBlockRowDto();
            if (isRoundtrip) {
                item.section = safe(getAt(row, 0));
                try {
                    item.rowIndex = Integer.parseInt(safe(getAt(row, 1)));
                } catch (Exception ex) {
                    item.rowIndex = r;
                }
                for (int c = 2; c < row.size(); c++) item.cells.add(safe(row.get(c)));
            } else {
                String c0 = safe(getAt(row, 0));
                if (row.size() >= 1 && !c0.isEmpty() && c0.length() <= 24) {
                    boolean restBlank = true;
                    for (int c = 1; c < row.size(); c++) {
                        if (!safe(row.get(c)).isEmpty()) {
                            restBlank = false;
                            break;
                        }
                    }
                    if (restBlank) currentSec = c0;
                }
                item.section = currentSec;
                item.rowIndex = r + 1;
                for (String cell : row) item.cells.add(safe(cell));
            }
            target.add(item);
        }
    }

    private int reconcileWithCmCustomers(DialPlanDatabaseDto db, List<CustomerDto> cmCustomers) {
        int matched = 0;
        Map<String, DialPlanCenterDto> existingByCm = new HashMap<>();
        for (DialPlanCenterDto c : db.centers) {
            CustomerDto hit = findCustomerMatch(c.project, cmCustomers);
            if (hit != null) {
                c.cmCustomerName = hit.name;
                if (safe(c.location).isEmpty() && !safe(hit.floor).isEmpty()) c.location = hit.floor;
                if (Boolean.TRUE.equals(hit.useVQueue)) c.useVQueue = true;
                if (Boolean.TRUE.equals(hit.useIvr)) c.useIvr = true;
                existingByCm.put(hit.name.toLowerCase(Locale.ROOT), c);
                matched++;
            }
        }
        for (CustomerDto cust : cmCustomers) {
            String key = safe(cust.name).toLowerCase(Locale.ROOT);
            if (key.isEmpty() || existingByCm.containsKey(key)) continue;
            DialPlanCenterDto c = new DialPlanCenterDto();
            c.id = DialPlanService.buildCenterId(cust.name, db.centers);
            c.status = cust.name.toLowerCase(Locale.ROOT).contains("test") ? "test" : "active";
            c.location = safe(cust.floor);
            c.project = cust.name;
            c.cmCustomerName = cust.name;
            c.useVQueue = Boolean.TRUE.equals(cust.useVQueue);
            c.useIvr = Boolean.TRUE.equals(cust.useIvr);
            c.sourceSheet = "Config보충";
            db.centers.add(c);
            matched++;
        }
        return matched;
    }

    private static CustomerDto findCustomerMatch(String project, List<CustomerDto> cmCustomers) {
        if (project == null || project.trim().isEmpty() || cmCustomers == null) return null;
        String norm = project.trim();
        String mappedAlias = EXCEL_TO_CM_ALIASES.get(norm.toLowerCase(Locale.ROOT));
        for (CustomerDto c : cmCustomers) {
            if (norm.equalsIgnoreCase(safe(c.name))) return c;
            if (mappedAlias != null && mappedAlias.equalsIgnoreCase(safe(c.name))) return c;
        }
        String compact = norm.replaceAll("\\s+", "").toLowerCase(Locale.ROOT);
        for (CustomerDto c : cmCustomers) {
            if (compact.equalsIgnoreCase(safe(c.name).replaceAll("\\s+", ""))) return c;
        }
        return null;
    }

    private static void inferCenterFlags(DialPlanDatabaseDto db) {
        if (db == null || db.centers == null) return;
        for (DialPlanCenterDto c : db.centers) {
            if (c.lines == null) c.lines = new ArrayList<>();
            if (!c.useIvr) {
                for (DialPlanLineDto ln : c.lines) {
                    if (!safe(ln.ivrFwPilot).isEmpty() || !safe(ln.ivrPdsChannel).isEmpty() || !safe(ln.testIvrDn).isEmpty()) {
                        c.useIvr = true;
                        break;
                    }
                }
            }
            if (!c.useVQueue) {
                for (DialPlanLineDto ln : c.lines) {
                    if (!safe(ln.inboundRsi).isEmpty() || !safe(ln.agentTransferRsi).isEmpty() || !safe(ln.agentQueue).isEmpty()) {
                        c.useVQueue = true;
                        break;
                    }
                }
            }
        }
    }

    private static List<List<String>> readSheetAsGrid(Sheet sheet, DataFormatter fmt, FormulaEvaluator eval) {
        int lastRow = sheet.getLastRowNum();
        List<List<String>> grid = new ArrayList<>();
        if (lastRow < 0) return grid;

        List<CellRangeAddress> merged = sheet.getMergedRegions();
        int maxCol = 0;
        for (int r = 0; r <= lastRow; r++) {
            Row row = sheet.getRow(r);
            if (row != null && row.getLastCellNum() > maxCol) {
                maxCol = row.getLastCellNum();
            }
        }
        if (maxCol <= 0) return grid;

        for (int r = 0; r <= lastRow; r++) {
            Row row = sheet.getRow(r);
            List<String> vals = new ArrayList<>(maxCol);
            for (int c = 0; c < maxCol; c++) {
                String v = readCellString(row, c, fmt, eval);
                if (v.isEmpty() && !merged.isEmpty()) {
                    for (CellRangeAddress region : merged) {
                        if (region.isInRange(r, c)) {
                            Row topRow = sheet.getRow(region.getFirstRow());
                            v = readCellString(topRow, region.getFirstColumn(), fmt, eval);
                            break;
                        }
                    }
                }
                vals.add(v);
            }
            grid.add(vals);
        }
        return grid;
    }

    private static String readCellString(Row row, int colIdx, DataFormatter fmt, FormulaEvaluator eval) {
        if (row == null) return "";
        Cell cell = row.getCell(colIdx);
        if (cell == null) return "";
        try {
            return safe(fmt.formatCellValue(cell, eval));
        } catch (Exception ex) {
            return safe(fmt.formatCellValue(cell));
        }
    }

    private void writeHeaderRow(Sheet sheet, String[] headers, int[] widths, CellStyle headerStyle) {
        Row hdr = sheet.createRow(0);
        hdr.setHeightInPoints(24f);
        for (int i = 0; i < headers.length; i++) {
            Cell c = hdr.createCell(i);
            c.setCellValue(headers[i]);
            c.setCellStyle(headerStyle);
            int w = (widths != null && i < widths.length) ? widths[i] : 16;
            sheet.setColumnWidth(i, w * 256);
        }
    }

    private void writeTextRow(Row row, CellStyle style, String... values) {
        row.setHeightInPoints(19f);
        for (int i = 0; i < values.length; i++) {
            Cell c = row.createCell(i);
            c.setCellValue(safe(values[i]));
            c.setCellStyle(style);
        }
    }

    private static CellStyle createHeaderStyle(XSSFWorkbook wb) {
        CellStyle st = wb.createCellStyle();
        Font f = wb.createFont();
        f.setBold(true);
        f.setColor(IndexedColors.WHITE.getIndex());
        f.setFontHeightInPoints((short) 10);
        st.setFont(f);
        st.setFillForegroundColor(IndexedColors.DARK_BLUE.getIndex());
        st.setFillPattern(FillPatternType.SOLID_FOREGROUND);
        st.setAlignment(HorizontalAlignment.CENTER);
        st.setVerticalAlignment(VerticalAlignment.CENTER);
        setThinBorders(st);
        return st;
    }

    private static CellStyle createDataStyle(XSSFWorkbook wb, boolean bold) {
        CellStyle st = wb.createCellStyle();
        Font f = wb.createFont();
        f.setBold(bold);
        f.setFontHeightInPoints((short) 10);
        st.setFont(f);
        st.setVerticalAlignment(VerticalAlignment.CENTER);
        st.setWrapText(true);
        setThinBorders(st);
        return st;
    }

    private static CellStyle createCenterGroupStyle(XSSFWorkbook wb, boolean closed) {
        CellStyle st = createDataStyle(wb, true);
        st.setFillForegroundColor((closed ? IndexedColors.GREY_25_PERCENT : IndexedColors.PALE_BLUE).getIndex());
        st.setFillPattern(FillPatternType.SOLID_FOREGROUND);
        return st;
    }

    private static void setThinBorders(CellStyle st) {
        st.setBorderTop(BorderStyle.THIN);
        st.setBorderBottom(BorderStyle.THIN);
        st.setBorderLeft(BorderStyle.THIN);
        st.setBorderRight(BorderStyle.THIN);
    }

    private static String normalizeStatus(String raw, String project) {
        String s = safe(raw);
        if ("종료".equals(s) || "closed".equalsIgnoreCase(s)) return "closed";
        if ("테스트".equals(s) || "test".equalsIgnoreCase(s)) return "test";
        if (RX_TEST_KW.matcher(safe(project)).find()) return "test";
        return "active";
    }

    private static String statusToKorean(String status) {
        if ("closed".equalsIgnoreCase(safe(status))) return "종료";
        if ("test".equalsIgnoreCase(safe(status))) return "테스트";
        return "운영";
    }

    private static boolean isSubHeaderRow(List<String> row) {
        String c2 = safe(getAt(row, 2));
        String c3 = safe(getAt(row, 3));
        return "프로젝트(콜센터)".equals(c2) || "대표번호".equals(c3) || "(세부업무)".equals(c3);
    }

    private static boolean isBlankRow(List<String> row) {
        if (row == null || row.isEmpty()) return true;
        for (String v : row) {
            if (!safe(v).isEmpty()) return false;
        }
        return true;
    }

    private static boolean isLineCompletelyBlank(DialPlanLineDto ln) {
        return safe(ln.subTask).isEmpty() && safe(ln.mainNumber).isEmpty() && safe(ln.carrier).isEmpty()
                && safe(ln.ownerName).isEmpty() && safe(ln.incomingNumber).isEmpty() && safe(ln.inboundRsi).isEmpty()
                && safe(ln.ivrPdsChannel).isEmpty() && safe(ln.ivrFwPilot).isEmpty() && safe(ln.agentTransferRsi).isEmpty()
                && safe(ln.agentPilot).isEmpty() && safe(ln.agentQueue).isEmpty() && safe(ln.agentPg).isEmpty()
                && safe(ln.phoneExt).isEmpty() && safe(ln.loginId).isEmpty() && safe(ln.callType).isEmpty()
                && safe(ln.entityNo).isEmpty() && safe(ln.trunkGroupNo).isEmpty() && safe(ln.testIvrDn).isEmpty()
                && safe(ln.note).isEmpty() && safe(ln.legacyIvrRsi).isEmpty();
    }

    private static int findHeaderRow(List<List<String>> rows, String... keywords) {
        int limit = Math.min(rows.size(), 15);
        for (int r = 0; r < limit; r++) {
            String joined = String.join("|", rows.get(r));
            int hits = 0;
            for (String kw : keywords) {
                if (joined.contains(kw)) hits++;
            }
            if (hits >= Math.min(2, keywords.length)) return r;
        }
        return -1;
    }

    private static Map<String, Integer> buildHeaderMap(List<String> headerRow) {
        Map<String, Integer> map = new HashMap<>();
        if (headerRow == null) return map;
        for (int i = 0; i < headerRow.size(); i++) {
            String h = normalizeHeader(headerRow.get(i));
            if (!h.isEmpty() && !map.containsKey(h)) {
                map.put(h, i);
            }
        }
        return map;
    }

    private static String normalizeHeader(String raw) {
        return safe(raw).replace("\r", " ").replace("\n", " ").replaceAll("\\s+", " ").trim().toLowerCase(Locale.ROOT);
    }

    private static String col(List<String> row, Map<String, Integer> map, String header, int fallbackIdx) {
        if (map != null && !map.isEmpty()) {
            Integer idx = map.get(normalizeHeader(header));
            if (idx != null) return safe(getAt(row, idx));
            return "";
        }
        return fallbackIdx >= 0 ? safe(getAt(row, fallbackIdx)) : "";
    }

    private static String getAt(List<String> row, int idx) {
        if (row == null || idx < 0 || idx >= row.size()) return "";
        return safe(row.get(idx));
    }

    private static String firstNonEmpty(String... vals) {
        for (String v : vals) {
            if (!safe(v).isEmpty()) return safe(v);
        }
        return "";
    }

    private static boolean parseBoolLoose(String raw) {
        String s = safe(raw).toLowerCase(Locale.ROOT);
        return "o".equals(s) || "y".equals(s) || "yes".equals(s) || "true".equals(s) || "1".equals(s) || "사용".equals(s);
    }

    private static void appendCsvRow(StringBuilder sb, List<String> vals) {
        for (int i = 0; i < vals.size(); i++) {
            if (i > 0) sb.append(',');
            String v = safe(vals.get(i));
            boolean quote = v.contains(",") || v.contains("\"") || v.contains("\n") || v.contains("\r");
            if (quote) {
                sb.append('"').append(v.replace("\"", "\"\"")).append('"');
            } else {
                sb.append(v);
            }
        }
        sb.append("\r\n");
    }

    private static List<List<String>> parseCsvText(String text) {
        List<List<String>> rows = new ArrayList<>();
        if (text == null || text.isEmpty()) return rows;
        if (text.charAt(0) == '\uFEFF') text = text.substring(1);

        List<String> curRow = new ArrayList<>();
        StringBuilder curField = new StringBuilder();
        boolean inQuotes = false;
        for (int i = 0; i < text.length(); i++) {
            char ch = text.charAt(i);
            if (inQuotes) {
                if (ch == '"') {
                    if (i + 1 < text.length() && text.charAt(i + 1) == '"') {
                        curField.append('"');
                        i++;
                    } else {
                        inQuotes = false;
                    }
                } else {
                    curField.append(ch);
                }
            } else {
                if (ch == '"') {
                    inQuotes = true;
                } else if (ch == ',') {
                    curRow.add(curField.toString());
                    curField.setLength(0);
                } else if (ch == '\r' || ch == '\n') {
                    if (ch == '\r' && i + 1 < text.length() && text.charAt(i + 1) == '\n') i++;
                    curRow.add(curField.toString());
                    curField.setLength(0);
                    rows.add(curRow);
                    curRow = new ArrayList<>();
                } else {
                    curField.append(ch);
                }
            }
        }
        if (curField.length() > 0 || !curRow.isEmpty()) {
            curRow.add(curField.toString());
            rows.add(curRow);
        }
        return rows;
    }

    private static byte[] readAllBytes(InputStream in) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) >= 0) {
            if (n > 0) out.write(buf, 0, n);
        }
        return out.toByteArray();
    }

    private static String decodeUtf8OrMs949(byte[] bytes) {
        try {
            CharBuffer cb = StandardCharsets.UTF_8.newDecoder()
                    .onMalformedInput(CodingErrorAction.REPORT)
                    .onUnmappableCharacter(CodingErrorAction.REPORT)
                    .decode(ByteBuffer.wrap(bytes));
            return cb.toString();
        } catch (CharacterCodingException ex) {
            return new String(bytes, Charset.forName("MS949"));
        }
    }

    private static String safe(String s) {
        return s == null ? "" : s.trim();
    }
}
