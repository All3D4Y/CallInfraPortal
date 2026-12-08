package com.gcti.portal.dto;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

public final class RbacDtos {
    private RbacDtos() {}

    public static class RbacPermissionRowDto {
        public String key;
        public String label;
        public String group;
        public boolean admin;
        public boolean operator;
        public boolean staff;
        public boolean viewer;

        public RbacPermissionRowDto() {}

        public RbacPermissionRowDto(
                String key,
                String label,
                String group,
                boolean admin,
                boolean operator,
                boolean staff,
                boolean viewer) {
            this.key = key;
            this.label = label;
            this.group = group;
            this.admin = admin;
            this.operator = operator;
            this.staff = staff;
            this.viewer = viewer;
        }
    }

    public static class MyPermissionsResponse {
        public String username;
        public String role;
        public String affiliationMajorId = "";
        public String affiliationMajorName = "";
        public String affiliationSubId = "";
        public String affiliationSubName = "";
        public boolean centerScoped;
        public boolean allowAgentGroup;
        public boolean allowApInfo;
        public boolean allowUnusedRead;
        public Map<String, Boolean> permissions = new LinkedHashMap<>();
    }

    public static class ExternalResourceConnectorDto {
        public String id;
        public String label;
        public String status;
        public String detail;
        public boolean configurable;
    }

    public static class AffiliationSubDto {
        public String id = "";
        public String name = "";
        public String description = "";
        public boolean centerScoped = false;
        public Map<String, Boolean> permissions = new LinkedHashMap<>();

        public AffiliationSubDto() {}

        public AffiliationSubDto(
                String id,
                String name,
                String description,
                boolean centerScoped,
                Map<String, Boolean> permissions) {
            this.id = id;
            this.name = name;
            this.description = description;
            this.centerScoped = centerScoped;
            if (permissions != null) this.permissions.putAll(permissions);
        }
    }

    public static class AffiliationMajorDto {
        public String id = "";
        public String name = "";
        public List<AffiliationSubDto> subs = new ArrayList<>();

        public AffiliationMajorDto() {}

        public AffiliationMajorDto(String id, String name, List<AffiliationSubDto> subs) {
            this.id = id;
            this.name = name;
            if (subs != null) this.subs.addAll(subs);
        }
    }

    public static class UnusedResourceConnectorsResponse {
        public List<ExternalResourceConnectorDto> connectors = new ArrayList<>();
    }
}
