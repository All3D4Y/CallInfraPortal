package com.gcti.portal.ccp.verify.dto;

import com.gcti.portal.ccp.dto.CcpDtos.CcpCenterSummaryDto;
import com.gcti.portal.ccp.dto.CcpDtos.CcpRawMetricSnapshot;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

public class CcpVerifyDtos {

    public static class CcpVerifyRawResponse {
        public String customerName = "";
        public CcpCenterSummaryDto summary;
        public List<CcpRawMetricSnapshot> rawMetrics = new ArrayList<>();
        public Map<String, Object> computedValues = new LinkedHashMap<>();
        public long generatedAtMs;
    }

    public static class CcpVerifyDiffRequest {
        public String customerName = "";
        public Map<String, String> expectedMetrics = new LinkedHashMap<>();
        public String pastedText = "";
    }

    public static class CcpVerifyDiffRow {
        public String metricKey = "";
        public String label = "";
        public double portalValue;
        public Double ccpulseValue;
        public Double delta;
        public String status = "UNCOMPARED";
        public String sourceStatTypes = "";
    }

    public static class CcpVerifyDiffResponse {
        public String customerName = "";
        public int totalRows;
        public int matchedCount;
        public int mismatchCount;
        public List<CcpVerifyDiffRow> rows = new ArrayList<>();
    }
}
