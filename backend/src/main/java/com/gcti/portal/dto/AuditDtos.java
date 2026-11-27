package com.gcti.portal.dto;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

public class AuditDtos {
    public static class AuditLogRowDto {
        public Long id;
        public String createdAt;
        public String operatorUsername;
        public String action;
        public String target;
        public String objectType;
        public String objectName;
        public String customer;
        public String folderPath;
        public String detail;
        public Map<String, Object> metadata = new LinkedHashMap<>();
    }

    public static class AuditLogPageResponse {
        public long totalCount;
        public int page;
        public int size;
        public List<AuditLogRowDto> items = new ArrayList<>();
    }
}
