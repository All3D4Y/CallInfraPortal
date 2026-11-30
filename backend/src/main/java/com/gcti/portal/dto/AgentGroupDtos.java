package com.gcti.portal.dto;

import java.util.ArrayList;
import java.util.List;

public class AgentGroupDtos {

    public static class AgentGroupWorkspaceRequest {
        public String customerName;
        public boolean includeOtherCenters;
        public boolean refresh;
    }

    public static class AgentGroupPersonItemDto {
        public int dbid;
        public String employeeId = "";
        public String userName = "";
        public String firstName = "";
        public String lastName = "";
        public String displayName = "";
        public boolean isAgent;
        public boolean enabled = true;
        public String agentLogin = "";
        public String folderPath = "";
        public String customerName = "";
        public boolean crossCenter;
        public int groupCount;
    }

    public static class AgentGroupItemDto {
        public int dbid;
        public String name = "";
        public String folderPath = "";
        public String shortFolder = "";
        public String state = "";
        public boolean virtualGroup;
        public String virtualReason = "";
        public int memberCount;
        public List<Integer> memberPersonDbids = new ArrayList<>();
    }

    public static class AgentGroupWorkspaceResponse {
        public String customer = "";
        public boolean restrictedToAssigned;
        public boolean canIncludeOtherCenters;
        public boolean includedOtherCenters;
        public List<String> agentGroupFolders = new ArrayList<>();
        public List<String> personFolders = new ArrayList<>();
        public List<AgentGroupItemDto> groups = new ArrayList<>();
        public List<AgentGroupPersonItemDto> centerPersons = new ArrayList<>();
        public List<AgentGroupPersonItemDto> extraMembers = new ArrayList<>();
        public List<AgentGroupPersonItemDto> otherCenterAgents = new ArrayList<>();
        public double elapsedSeconds;
    }

    public static class AgentGroupAssignRequest {
        public String customerName;
        public int groupDbid;
        public List<Integer> addPersonDbids = new ArrayList<>();
        public List<Integer> removePersonDbids = new ArrayList<>();
    }

    public static class AgentGroupAssignResponse {
        public boolean ok = true;
        public String customer = "";
        public int groupDbid;
        public String groupName = "";
        public int addedCount;
        public int removedCount;
        public int totalMemberCount;
        public List<Integer> memberPersonDbids = new ArrayList<>();
        public List<String> addedLabels = new ArrayList<>();
        public List<String> removedLabels = new ArrayList<>();
        public String message = "";
        public double elapsedSeconds;
    }
}
