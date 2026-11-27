package com.gcti.portal.ccp.verify.service;

import com.gcti.portal.ccp.dto.CcpDtos.CcpCenterSummaryDto;
import com.gcti.portal.ccp.dto.CcpDtos.CcpRawMetricSnapshot;
import com.gcti.portal.ccp.service.CcpRawMetricProvider;
import com.gcti.portal.ccp.verify.dto.CcpVerifyDtos.CcpVerifyDiffRequest;
import com.gcti.portal.ccp.verify.dto.CcpVerifyDtos.CcpVerifyDiffResponse;
import com.gcti.portal.ccp.verify.dto.CcpVerifyDtos.CcpVerifyDiffRow;
import com.gcti.portal.ccp.verify.dto.CcpVerifyDtos.CcpVerifyRawResponse;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;

@Service
@ConditionalOnProperty(name = "ccp.verify.enabled", havingValue = "true")
public class CcpVerifyService {

    private final CcpRawMetricProvider rawProvider;

    public CcpVerifyService(CcpRawMetricProvider rawProvider) {
        this.rawProvider = rawProvider;
    }

    public CcpVerifyRawResponse getRawSnapshot(String customerName) {
        String cf = customerName != null ? customerName.trim() : "";
        CcpVerifyRawResponse resp = new CcpVerifyRawResponse();
        resp.customerName = cf;
        resp.generatedAtMs = System.currentTimeMillis();
        resp.rawMetrics = rawProvider.listRawSnapshots(cf);
        if (!cf.isEmpty()) {
            resp.summary = rawProvider.getCenterSummarySnapshot(cf);
            if (resp.summary != null) {
                resp.computedValues = flattenSummaryValues(resp.summary);
            }
        }
        return resp;
    }

    public CcpVerifyDiffResponse compareDiff(CcpVerifyDiffRequest req) {
        if (req == null || req.customerName == null || req.customerName.trim().isEmpty()) {
            throw new IllegalArgumentException("비교할 고객사(센터)를 선택하세요.");
        }
        String cname = req.customerName.trim();
        CcpCenterSummaryDto summary = rawProvider.getCenterSummarySnapshot(cname);
        if (summary == null) {
            throw new IllegalArgumentException("센터 정보를 찾을 수 없습니다: " + cname);
        }

        Map<String, Double> expected = new LinkedHashMap<>();
        if (req.expectedMetrics != null) {
            for (Map.Entry<String, String> e : req.expectedMetrics.entrySet()) {
                Double d = tryParseDouble(e.getValue());
                if (d != null) expected.put(normKey(e.getKey()), d);
            }
        }
        if (req.pastedText != null && !req.pastedText.trim().isEmpty()) {
            String[] lines = req.pastedText.split("\\r?\\n");
            for (String line : lines) {
                String trimmed = line.trim();
                if (trimmed.isEmpty()) continue;
                String[] parts = trimmed.split("[,=:\\t]+", 2);
                if (parts.length == 2) {
                    Double d = tryParseDouble(parts[1]);
                    if (d != null) expected.put(normKey(parts[0]), d);
                }
            }
        }

        CcpVerifyDiffResponse resp = new CcpVerifyDiffResponse();
        resp.customerName = cname;

        Object[][] defs = new Object[][] {
            { "loggedInAgents", "로그인수 (LoggedIn)", (double) summary.loggedInAgents, "CurrNumberAgentsLoggedIn" },
            { "waitAgents", "대기 (Wait)", (double) summary.waitAgents, "CurrNumberAgentsInWaitStatus" },
            { "onCallAgents", "통화 (OnCall)", (double) summary.onCallAgents, "CurrNumberAgentsOnCallStatus" },
            { "acwAgents", "후처리 (ACW)", (double) summary.acwAgents, "CurrNumberAgentsInWorkStatus" },
            { "notReadyAgents", "총이석 (NotReady)", (double) summary.notReadyAgents, "CurrNumberAgentsInNotReadyStatus" },
            { "waitingCalls", "대기호 (Waiting)", (double) summary.waitingCalls, "CurrNumberWaitingCalls" },
            { "maxWaitTimeSec", "최장대기(초)", (double) summary.maxWaitTimeSec, "CurrMaxCallWaitingTime" },
            { "enteredCalls", "금일 인입 (Entered)", (double) summary.enteredCalls, "Total_Calls_Entered" },
            { "answeredCalls", "금일 응답 (Answered)", (double) summary.answeredCalls, "Total_Calls_Answered" },
            { "abandonedCalls", "금일 포기 (Abandoned)", (double) summary.abandonedCalls, "Total_Calls_Abandoned" },
            { "answerRatePercent", "응답률 (%)", summary.answerRatePercent, "Derived(Answered/Entered)" },
            { "slaPercent", "SLA (%)", summary.slaPercent, "ServiceFactor" },
            { "inboundCalls", "그룹 IB 수", (double) summary.inboundCalls, "Total_Calls_Inbound" },
            { "outboundCalls", "그룹 OB 수", (double) summary.outboundCalls, "Total_Calls_Outbound" },
            { "inboundTalkTimeSec", "IB 통화시간(초)", (double) summary.inboundTalkTimeSec, "Total_Talk_Time_Inbound" },
            { "workTimeSec", "후처리시간(초)", (double) summary.workTimeSec, "Total_Work_Time" },
            { "loginTimeSec", "총로그인시간(초)", (double) summary.loginTimeSec, "Total_Login_Time" }
        };

        for (Object[] def : defs) {
            String key = (String) def[0];
            String label = (String) def[1];
            double portalVal = (Double) def[2];
            String statSrc = (String) def[3];
            Double expVal = findExpected(expected, key, label);
            addDiffRow(resp, key, label, portalVal, expVal, statSrc);
        }

        for (Map.Entry<String, Integer> re : summary.reasonCounts.entrySet()) {
            String key = "reason_" + re.getKey();
            Double expVal = findExpected(expected, key, re.getKey());
            addDiffRow(resp, key, "이석(" + re.getKey() + ")", re.getValue().doubleValue(), expVal, "nrReasonCode");
        }
        return resp;
    }

    public String exportCsv(String customerName) {
        CcpVerifyRawResponse raw = getRawSnapshot(customerName);
        StringBuilder sb = new StringBuilder("\uFEFF");
        sb.append("Customer,Tier,ObjectType,ObjectId,StatType,TimeProfile,TimeRange,Filter,Status,IntValue,StringValue,IntervalLen,Error,UpdatedAtMs\r\n");
        List<CcpRawMetricSnapshot> rows = raw.rawMetrics;
        for (CcpRawMetricSnapshot r : rows) {
            sb.append(csv(r.customerName)).append(',')
              .append(csv(r.tier)).append(',')
              .append(csv(r.objectType)).append(',')
              .append(csv(r.objectId)).append(',')
              .append(csv(r.statType)).append(',')
              .append(csv(r.timeProfile)).append(',')
              .append(csv(r.timeRange)).append(',')
              .append(csv(r.filter)).append(',')
              .append(csv(r.status)).append(',')
              .append(r.intValue != null ? r.intValue : "").append(',')
              .append(csv(r.stringValue)).append(',')
              .append(r.intervalLength != null ? r.intervalLength : "").append(',')
              .append(csv(r.lastError)).append(',')
              .append(r.updatedAtMs).append("\r\n");
        }
        return sb.toString();
    }

    private static void addDiffRow(
            CcpVerifyDiffResponse resp,
            String key,
            String label,
            double portalVal,
            Double expVal,
            String src) {
        CcpVerifyDiffRow row = new CcpVerifyDiffRow();
        row.metricKey = key;
        row.label = label;
        row.portalValue = portalVal;
        row.ccpulseValue = expVal;
        row.sourceStatTypes = src;
        if (expVal != null) {
            row.delta = Math.round((portalVal - expVal) * 100.0) / 100.0;
            if (Math.abs(row.delta) <= 0.1) {
                row.status = "MATCH";
                resp.matchedCount++;
            } else {
                row.status = "DIFF";
                resp.mismatchCount++;
            }
        }
        resp.rows.add(row);
        resp.totalRows++;
    }

    private static Double findExpected(Map<String, Double> expected, String key, String label) {
        Double v = expected.get(normKey(key));
        if (v != null) return v;
        return expected.get(normKey(label));
    }

    private static Map<String, Object> flattenSummaryValues(CcpCenterSummaryDto s) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("loggedInAgents", s.loggedInAgents);
        m.put("waitAgents", s.waitAgents);
        m.put("onCallAgents", s.onCallAgents);
        m.put("acwAgents", s.acwAgents);
        m.put("notReadyAgents", s.notReadyAgents);
        m.put("waitingCalls", s.waitingCalls);
        m.put("maxWaitTimeSec", s.maxWaitTimeSec);
        m.put("enteredCalls", s.enteredCalls);
        m.put("answeredCalls", s.answeredCalls);
        m.put("abandonedCalls", s.abandonedCalls);
        m.put("answerRatePercent", s.answerRatePercent);
        m.put("slaPercent", s.slaPercent);
        m.put("inboundCalls", s.inboundCalls);
        m.put("outboundCalls", s.outboundCalls);
        m.put("inboundTalkTimeSec", s.inboundTalkTimeSec);
        m.put("workTimeSec", s.workTimeSec);
        m.put("loginTimeSec", s.loginTimeSec);
        m.put("reasonCounts", s.reasonCounts);
        return m;
    }

    private static String normKey(String k) {
        return k == null ? "" : k.toLowerCase(Locale.ROOT).replaceAll("[\\s_()%-]+", "");
    }

    private static Double tryParseDouble(String s) {
        if (s == null) return null;
        String clean = s.replaceAll("[,%초건명 ]+", "").trim();
        if (clean.isEmpty()) return null;
        try { return Double.parseDouble(clean); } catch (Exception ex) { return null; }
    }

    private static String csv(String v) {
        String s = v == null ? "" : v;
        return "\"" + s.replace("\"", "\"\"") + "\"";
    }
}
