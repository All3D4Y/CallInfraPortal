package com.gcti.portal.dto;

import java.util.ArrayList;
import java.util.List;

public class OxeDtos {
    public static class OxeValidateRequest {
        public String dnRaw;
        public String ctiRaw;
    }

    public static class NumberErrorSpanDto {
        public int start;
        public int length;
        public String token;
        public String message;
    }

    public static class NumberParseResultDto {
        public List<String> items = new ArrayList<>();
        public List<String> errors = new ArrayList<>();
        public List<NumberErrorSpanDto> errorSpans = new ArrayList<>();
    }

    public static class OxeValidateResponse {
        public NumberParseResultDto dn = new NumberParseResultDto();
        public NumberParseResultDto cti = new NumberParseResultDto();
    }

    public static class OxeScriptRequest {
        public String mode = "create"; // create | delete
        public String customerName;
        public String dnRaw;
        public String ctiRaw;
        public String entityNo;
        public String agentPg;
        public String profileExt;
        public String profileLogin;
        public int nodeNumber = 1;
        public String deliveryMode = "COPY"; // COPY | SAVE_SH | SSH_FUTURE
    }

    public static class OxeScriptResponse {
        public boolean ok;
        public List<String> errors = new ArrayList<>();
        public String script = "";
        public List<String> dnList = new ArrayList<>();
        public List<String> ctiList = new ArrayList<>();
        public int lineCount;
        public String executionMode = "MANUAL_COPY";
        public String message = "";
    }

    public static class OxeCheckCmdRequest {
        public String dnRaw;
        public String ctiRaw;
        public int nodeNumber = 1;
    }

    public static class OxeCheckCmdResponse {
        public boolean ok;
        public List<String> errors = new ArrayList<>();
        public String command = "";
        public List<String> dnList = new ArrayList<>();
        public List<String> ctiList = new ArrayList<>();
    }
}
