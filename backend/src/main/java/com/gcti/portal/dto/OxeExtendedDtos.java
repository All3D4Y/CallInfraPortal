package com.gcti.portal.dto;

import com.gcti.portal.dto.OxeDtos.NumberErrorSpanDto;
import java.util.ArrayList;
import java.util.List;

public class OxeExtendedDtos {

    public static class OxeUnifiedValidateRequest {
        public String raw;
    }

    public static class OxeUnifiedTokenDto {
        public String number;
        public String kind; // "DN" | "CTI"

        public OxeUnifiedTokenDto() {}

        public OxeUnifiedTokenDto(String number, String kind) {
            this.number = number;
            this.kind = kind;
        }
    }

    public static class OxeUnifiedValidateResponse {
        public boolean ok;
        public String dnRaw = "";
        public String ctiRaw = "";
        public List<String> dnList = new ArrayList<>();
        public List<String> ctiList = new ArrayList<>();
        public List<OxeUnifiedTokenDto> tokens = new ArrayList<>();
        public List<String> errors = new ArrayList<>();
        public List<NumberErrorSpanDto> errorSpans = new ArrayList<>();
    }

    public static class OxeCheckRequest {
        public String unifiedRaw;
        public String dnRaw;
        public String ctiRaw;
        public Integer nodeNumber;
        public String targetNode; // "A" | "B" | ""
    }

    public static class OxeCheckItemDto {
        public String kind; // "E" | "C"
        public String number;
        public boolean exists;
        public String entityNo = "";
        public List<String> pgs = new ArrayList<>();
        public String customerName = "";
    }

    public static class OxeCheckResponse {
        public boolean ok;
        public boolean sshEnabled;
        public boolean sshConfigured;
        public String host = "";
        public String nodeLabel = "";
        public double elapsedSeconds;
        public List<String> dnList = new ArrayList<>();
        public List<String> ctiList = new ArrayList<>();
        public List<OxeCheckItemDto> items = new ArrayList<>();
        public String error = "";
        public String rawOutput = "";
    }

    public static class OxeExecuteRequest {
        public String mode; // "create" | "delete"
        public String customerName;
        public String unifiedRaw;
        public String dnRaw;
        public String ctiRaw;
        public String entityNo;
        public String agentPg;
        public String profileExt;
        public String profileLogin;
        public Integer nodeNumber;
        public String targetNode; // "A" | "B" | ""
    }

    public static class OxeExecuteResponse {
        public boolean ok;
        public boolean sshExecuted;
        public boolean sshConfigured;
        public String executionMode = "MANUAL_COPY"; // "SSH_AUTO" | "MANUAL_COPY"
        public String host = "";
        public String nodeLabel = "";
        public double elapsedSeconds;
        public List<String> errors = new ArrayList<>();
        public List<String> dnList = new ArrayList<>();
        public List<String> ctiList = new ArrayList<>();
        public String script = "";
        public int lineCount;
        public String stdoutText = "";
        public String stderrText = "";
        public String message = "";
    }

    public static class OxeSshStatusResponse {
        public boolean sshEnabled;
        public boolean sshConfigured;
        public String activeNode = "A";
        public String sshHostA = "10.62.130.34";
        public String sshHostB = "10.62.130.36";
        public int sshPort = 22;
        public String sshUsername = "";
        public String sshAuthMode = "PASSWORD";
        public boolean hasSshPassword;
        public boolean hasSshPrivateKey;
        public int defaultNode = 1;
        public String profExt = "31090";
        public String profLogin = "71090";
    }

    public static class OxeSshTestRequest {
        public String targetNode;
        public String host;
        public Integer sshPort;
        public String sshUsername;
        public String sshAuthMode;
        public String sshPassword;
        public String sshPrivateKey;
    }

    public static class OxeSshTestResponse {
        public boolean ok;
        public String host = "";
        public int port = 22;
        public String username = "";
        public double elapsedSeconds;
        public String output = "";
        public String error = "";
    }
}
