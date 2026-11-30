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
        public boolean allowAgentGroup;
        public Map<String, Boolean> permissions = new LinkedHashMap<>();
    }

    public static class ExternalResourceConnectorDto {
        public String id;
        public String label;
        public String status;
        public String detail;
        public boolean configurable;
    }

    public static class UnusedResourceConnectorsResponse {
        public List<ExternalResourceConnectorDto> connectors = new ArrayList<>();
    }
}
