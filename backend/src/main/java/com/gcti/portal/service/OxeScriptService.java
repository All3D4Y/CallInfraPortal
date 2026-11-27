package com.gcti.portal.service;

import com.gcti.portal.dto.OxeDtos.NumberErrorSpanDto;
import com.gcti.portal.dto.OxeDtos.NumberParseResultDto;
import com.gcti.portal.dto.OxeDtos.OxeCheckCmdRequest;
import com.gcti.portal.dto.OxeDtos.OxeCheckCmdResponse;
import com.gcti.portal.dto.OxeDtos.OxeScriptRequest;
import com.gcti.portal.dto.OxeDtos.OxeScriptResponse;
import com.gcti.portal.dto.OxeDtos.OxeValidateRequest;
import com.gcti.portal.dto.OxeDtos.OxeValidateResponse;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.stereotype.Service;

@Service
public class OxeScriptService {

    /**
     * Extension point for Phase 2 direct SSH execution against OXE nodes (.34/.36:22).
     * Phase 1 uses ManualCopyOxeExecutor (script generation + clipboard/file download).
     */
    public interface OxeCommandExecutor {
        String getMode();
        OxeScriptResponse executeOrPrepare(OxeScriptRequest req, OxeScriptResponse built);
    }

    private static final Pattern DIGITS_ONLY = Pattern.compile("^\\d+$");
    private static final Pattern RANGE_PATTERN = Pattern.compile("^(\\d+)[~\\-](\\d+)$");
    private static final Pattern TOKEN_PATTERN = Pattern.compile("[^,;\\r\\n\\s\\t]+");

    private final AuditService auditService;

    public OxeScriptService(AuditService auditService) {
        this.auditService = auditService;
    }

    public OxeValidateResponse validate(OxeValidateRequest req) {
        OxeValidateResponse resp = new OxeValidateResponse();
        resp.dn = parseNumbersStrict(req != null ? req.dnRaw : "", "3", 5, "내선번호");
        resp.cti = parseNumbersStrict(req != null ? req.ctiRaw : "", "7", 5, "CTI");
        return resp;
    }

    public NumberParseResultDto parseNumbersStrict(String raw, String requiredPrefix, int requiredLength, String fieldLabel) {
        NumberParseResultDto res = new NumberParseResultDto();
        if (raw == null || raw.trim().isEmpty()) return res;

        Set<String> seen = new LinkedHashSet<>();
        Matcher tm = TOKEN_PATTERN.matcher(raw);
        while (tm.find()) {
            String tok = tm.group();
            int start = tm.start();
            int len = tok.length();

            if (tok.contains("~") || tok.contains("-")) {
                Matcher rm = RANGE_PATTERN.matcher(tok);
                if (!rm.matches()) {
                    addParseError(res, start, len, tok, String.format("%s 범위 형식 오류: '%s' (예: 39950~39955)", fieldLabel, tok));
                    continue;
                }
                String sStr = rm.group(1);
                String eStr = rm.group(2);
                String errS = getTokenFormatError(sStr, requiredPrefix, requiredLength, fieldLabel);
                if (errS != null) addParseError(res, start, sStr.length(), sStr, errS);
                String errE = getTokenFormatError(eStr, requiredPrefix, requiredLength, fieldLabel);
                if (errE != null) addParseError(res, start + sStr.length() + 1, eStr.length(), eStr, errE);
                if (errS != null || errE != null) continue;

                long a = Long.parseLong(sStr);
                long b = Long.parseLong(eStr);
                if (b < a) {
                    addParseError(res, start, len, tok, String.format("%s 범위 역전 오류: '%s' (끝 번호가 시작 번호보다 작음)", fieldLabel, tok));
                    continue;
                }
                if ((b - a + 1) > 500) {
                    addParseError(res, start, len, tok, String.format("단일 범위 과다: '%s' (최대 500건 제한)", tok));
                    continue;
                }
                int width = sStr.length();
                for (long n = a; n <= b; n++) {
                    String val = padLeftZero(n, width);
                    if (seen.add(val)) res.items.add(val);
                }
            } else if (DIGITS_ONLY.matcher(tok).matches()) {
                String errTok = getTokenFormatError(tok, requiredPrefix, requiredLength, fieldLabel);
                if (errTok != null) {
                    addParseError(res, start, len, tok, errTok);
                    continue;
                }
                if (seen.add(tok)) res.items.add(tok);
            } else {
                addParseError(res, start, len, tok, String.format("%s 형식이 맞지 않습니다: '%s' (숫자 또는 ~ 범위만 허용)", fieldLabel, tok));
            }
        }
        return res;
    }

    public OxeScriptResponse buildAndValidate(OxeScriptRequest req, boolean recordAudit) {
        OxeScriptResponse result = new OxeScriptResponse();
        String mode = req != null && "delete".equalsIgnoreCase(safeTrim(req.mode)) ? "delete" : "create";
        NumberParseResultDto dnParsed = parseNumbersStrict(req != null ? req.dnRaw : "", "3", 5, "내선번호");
        NumberParseResultDto ctiParsed = parseNumbersStrict(req != null ? req.ctiRaw : "", "7", 5, "CTI");

        result.errors.addAll(dnParsed.errors);
        result.errors.addAll(ctiParsed.errors);

        List<String> oxeDns = dnParsed.items;
        List<String> oxeCtis = ctiParsed.items;
        if (oxeDns.isEmpty() && oxeCtis.isEmpty() && result.errors.isEmpty()) {
            result.errors.add("내선번호(3XXXX) 또는 CTI 번호(7XXXX)를 입력하세요.");
        }

        String ent = safeTrim(req != null ? req.entityNo : "");
        String pg = safeTrim(req != null ? req.agentPg : "");
        String pExt = safeTrim(req != null ? req.profileExt : "");
        String pLog = safeTrim(req != null ? req.profileLogin : "");
        int nodeNumber = (req != null && req.nodeNumber > 0) ? req.nodeNumber : 1;

        if ("create".equals(mode)) {
            if (!oxeCtis.isEmpty()) {
                if (!DIGITS_ONLY.matcher(ent).matches()) result.errors.add("Entity NO 값이 누락되었거나 숫자가 아닙니다.");
                if (!DIGITS_ONLY.matcher(pg).matches()) result.errors.add("Agent PG 값이 누락되었거나 숫자가 아닙니다.");
                if (!DIGITS_ONLY.matcher(pLog).matches()) result.errors.add("기준 Login(Profile) 번호가 숫자가 아닙니다.");
            }
            if (!oxeDns.isEmpty() && !DIGITS_ONLY.matcher(pExt).matches()) {
                result.errors.add("기준 내선(Profile) 번호가 숫자가 아닙니다.");
            }
        }

        if (!result.errors.isEmpty()) {
            result.ok = false;
            return result;
        }

        List<String> lines = new ArrayList<>();
        String ts = new SimpleDateFormat("yyyyMMdd_HHmmss", Locale.ROOT).format(new Date());
        String cfgFile = String.format(Locale.ROOT, "/tmp/oxe_%s_%s.cfg", mode, ts);

        lines.add("#!/bin/sh");
        lines.add("# ===================================================================");

        if ("create".equals(mode)) {
            lines.add("# [Alcatel OXE R12.4 Create]");
            lines.add(String.format(Locale.ROOT, "# Ext(%d): %s", oxeDns.size(), String.join(", ", oxeDns)));
            lines.add(String.format(Locale.ROOT, "# Login(%d): %s | Entity=%s | PG=%s", oxeCtis.size(), String.join(", ", oxeCtis), ent, pg));
            lines.add("# ===================================================================");
            lines.add(String.format(Locale.ROOT, "cat << 'EOF_OXE' > \"%s\"", cfgFile));

            for (String dn : oxeDns) {
                lines.add(String.format(Locale.ROOT, "CREATE Profiled_Subscriber   \"%d\": \"%s\"", nodeNumber, dn));
                lines.add("{");
                lines.add(" Station_Type = \"NOE_C_IP\",");
                lines.add(String.format(Locale.ROOT, " Station_Profil_From = \"%s\",", pExt));
                lines.add(String.format(Locale.ROOT, " Keys_Profil_From = \"%s\"", pExt));
                lines.add("}");
            }

            for (String id : oxeCtis) {
                lines.add(String.format(Locale.ROOT, "CREATE Profiled_Subscriber   \"%d\": \"%s\"", nodeNumber, id));
                lines.add("{");
                lines.add(" Station_Type = \"NOE_C_Color_IP\",");
                lines.add(String.format(Locale.ROOT, " Entity_Number = \"%s\",", ent));
                lines.add(String.format(Locale.ROOT, " Station_Profil_From = \"%s\",", pLog));
                lines.add(String.format(Locale.ROOT, " Keys_Profil_From = \"%s\"", pLog));
                lines.add("}");
                lines.add(String.format(Locale.ROOT, "CREATE ACD2_Attaching_List   \"%d\": \"1\": \"1\": \"1\": \"%s\":", nodeNumber, id));
                lines.add(String.format(Locale.ROOT, " \"%s\"", pg));
                lines.add(String.format(Locale.ROOT, "SET ACD2_Operator_data   \"%d\": \"1\": \"1\": \"1\": \"%s\"", nodeNumber, id));
                lines.add("{");
                lines.add(" Agent_Facility = {\"TRUE\",\"FALSE\"}");
                lines.add("}");
            }

            lines.add("EOF_OXE");
            lines.add(String.format(Locale.ROOT, "if mgr -nodico -x \"%s\"; then", cfgFile));
            lines.add(String.format(Locale.ROOT, "    mgr -nodico -X \"%s\" && echo \"[OK] OXE Create completed.\"", cfgFile));
            lines.add("else");
            lines.add("    echo \"[ABORT] mgr -nodico -x syntax check failed.\"");
            lines.add("fi");
            lines.add(String.format(Locale.ROOT, "rm -f \"%s\"", cfgFile));
        } else {
            lines.add("# [Alcatel OXE R12.4 Delete]");
            lines.add(String.format(Locale.ROOT, "# Query attached PGs -> Delete PG -> Delete Login(%d) -> Delete Ext(%d)", oxeCtis.size(), oxeDns.size()));
            lines.add("# ===================================================================");
            lines.add(String.format(Locale.ROOT, ": > \"%s\"", cfgFile));

            if (!oxeCtis.isEmpty()) {
                String ctiJoined = String.join(" ", oxeCtis);
                lines.add("for id in " + ctiJoined + "; do");
                lines.add(String.format(Locale.ROOT,
                        "    pgs=$(printf 'ACD2_Attaching_List\\n4\\n%d\\n1\\n1\\n1\\n%%s\\n1\\n1\\n$\\n$\\n' \"$id\" | mgr -nodico -line 2>/dev/null | awk -F':' '/Processing_Group_MCDU/{gsub(/[^0-9]/,\"\",$2); if($2!=\"\") print $2}')",
                        nodeNumber));
                lines.add("    for pg in $pgs; do");
                lines.add(String.format(Locale.ROOT,
                        "        printf 'DELETE ACD2_Attaching_List   \"%%s\": \"1\": \"1\": \"1\": \"%%s\":\\n \"%%s\"\\n' \"%d\" \"$id\" \"$pg\" >> \"%s\"",
                        nodeNumber, cfgFile));
                lines.add("    done");
                lines.add(String.format(Locale.ROOT,
                        "    printf 'DELETE Subscriber   \"%%s\": \"%%s\"\\n' \"%d\" \"$id\" >> \"%s\"",
                        nodeNumber, cfgFile));
                lines.add("done");
            }

            if (!oxeDns.isEmpty()) {
                String dnJoined = String.join(" ", oxeDns);
                lines.add("for dn in " + dnJoined + "; do");
                lines.add(String.format(Locale.ROOT,
                        "    printf 'DELETE Subscriber   \"%%s\": \"%%s\"\\n' \"%d\" \"$dn\" >> \"%s\"",
                        nodeNumber, cfgFile));
                lines.add("done");
            }

            lines.add(String.format(Locale.ROOT, "if [ -s \"%s\" ]; then", cfgFile));
            lines.add(String.format(Locale.ROOT, "    if mgr -nodico -x \"%s\"; then", cfgFile));
            lines.add(String.format(Locale.ROOT, "        mgr -nodico -X \"%s\" && echo \"[OK] OXE Delete completed.\"", cfgFile));
            lines.add("    else");
            lines.add("        echo \"[ABORT] mgr -nodico -x syntax check failed.\"");
            lines.add("    fi");
            lines.add("fi");
            lines.add(String.format(Locale.ROOT, "rm -f \"%s\"", cfgFile));
        }

        String script = String.join("\n", lines) + "\n";
        validateGeneratedSyntax(script, mode, result.errors);
        result.ok = result.errors.isEmpty();
        result.script = result.ok ? script : "";
        result.dnList = oxeDns;
        result.ctiList = oxeCtis;
        result.lineCount = lines.size();
        result.executionMode = "MANUAL_COPY";
        result.message = result.ok
                ? "OXE 스크립트 생성 완료 (웹 포탈 1차는 원클릭 복사 / .sh 저장 지원)"
                : String.join("; ", result.errors);

        if (result.ok && recordAudit) {
            String cust = req != null ? safeTrim(req.customerName) : "";
            String dMode = req != null ? safeTrim(req.deliveryMode) : "COPY";
            Map<String, Object> meta = new LinkedHashMap<>();
            meta.put("node", nodeNumber);
            meta.put("entityNo", ent);
            meta.put("agentPg", pg);
            meta.put("profileExt", pExt);
            meta.put("profileLogin", pLog);
            meta.put("deliveryMode", dMode);
            meta.put("dnCount", oxeDns.size());
            meta.put("ctiCount", oxeCtis.size());
            String summaryName = (!oxeDns.isEmpty() ? ("Ext:" + oxeDns.get(0) + (oxeDns.size() > 1 ? "+" + (oxeDns.size() - 1) : "")) : "")
                    + (!oxeCtis.isEmpty() ? (" CTI:" + oxeCtis.get(0) + (oxeCtis.size() > 1 ? "+" + (oxeCtis.size() - 1) : "")) : "");
            auditService.recordWithOperator(
                    auditService.currentUsername(),
                    "OXE_" + mode.toUpperCase(Locale.ROOT) + "_SCRIPT",
                    "PBX",
                    "OXE Script",
                    summaryName.trim(),
                    cust,
                    "",
                    String.format(Locale.ROOT, "Node=%d, Ext=%d건, CTI=%d건, 방식=%s", nodeNumber, oxeDns.size(), oxeCtis.size(), dMode),
                    meta);
        }

        return result;
    }

    public OxeCheckCmdResponse buildCheckCommand(OxeCheckCmdRequest req) {
        NumberParseResultDto dnParsed = parseNumbersStrict(req != null ? req.dnRaw : "", "3", 5, "내선번호");
        NumberParseResultDto ctiParsed = parseNumbersStrict(req != null ? req.ctiRaw : "", "7", 5, "CTI");

        OxeCheckCmdResponse resp = new OxeCheckCmdResponse();
        resp.errors.addAll(dnParsed.errors);
        resp.errors.addAll(ctiParsed.errors);
        resp.dnList = dnParsed.items;
        resp.ctiList = ctiParsed.items;

        if (resp.dnList.isEmpty() && resp.ctiList.isEmpty() && resp.errors.isEmpty()) {
            resp.errors.add("조회할 내선번호(3XXXX) 또는 CTI(7XXXX)를 입력하세요.");
        }
        if (!resp.errors.isEmpty()) {
            resp.ok = false;
            return resp;
        }

        int node = (req != null && req.nodeNumber > 0) ? req.nodeNumber : 1;
        String dns = String.join(" ", resp.dnList);
        String ctis = String.join(" ", resp.ctiList);

        StringBuilder sb = new StringBuilder();
        sb.append(String.format(Locale.ROOT, "_nd=%d; _dns=\"%s\"; _ctis=\"%s\"; ", node, dns, ctis));
        sb.append("_sub=$({ printf 'Subscriber\\n4\\n%s\\n1\\n2\\n' \"$_nd\"; for x in $_dns $_ctis; do printf '%s\\n' \"$x\"; done; printf '$\\n$\\n$\\n$\\n'; } ");
        sb.append("| mgr -nodico -line 2>/dev/null ");
        sb.append("| awk '/GOT_NO_ANSWER|Displaying Object/{c=\"\"}/^[[:space:]]*Directory_Number[[:space:]]*:/{c=$NF;gsub(/[^0-9]/,\"\",c);if(c!=\"\")ex[c]=1}/^[[:space:]]*Entity_Number[[:space:]]*:/{if(c!=\"\"){v=$NF;gsub(/[^0-9]/,\"\",v);ent[c]=v}}END{for(k in ex)printf \"%s=%s \",k,ent[k]}'); ");
        sb.append("for x in $_dns; do _e=\"\"; _f=0; for p in $_sub; do case \"$p\" in \"$x=\"*) _e=\"${p#*=}\"; _f=1; break ;; esac; done; ");
        sb.append("if [ \"$_f\" = \"1\" ]; then echo \"[EXT] $x : USED (Entity=$_e)\"; else echo \"[EXT] $x : FREE\"; fi; done; ");
        sb.append("for x in $_ctis; do _e=\"\"; _f=0; _pg=\"\"; for p in $_sub; do case \"$p\" in \"$x=\"*) _e=\"${p#*=}\"; _f=1; break ;; esac; done; ");
        sb.append("if [ \"$_f\" = \"1\" ]; then _pg=$(printf 'ACD2_Attaching_List\\n4\\n%s\\n1\\n1\\n1\\n%s\\n1\\n1\\n$\\n$\\n' \"$_nd\" \"$x\" | mgr -nodico -line 2>/dev/null | awk -F':' 'BEGIN{m=0}/Processing_Group_MCDU/{gsub(/[^0-9]/,\"\",$2);if($2!=\"\"){printf \"%s%s\",(m?\",\":\"\"),$2;m++}}'); echo \"[CTI] $x : USED (Entity=$_e, PG=$_pg)\"; else echo \"[CTI] $x : FREE\"; fi; done\n");

        resp.ok = true;
        resp.command = sb.toString();
        return resp;
    }

    private static void validateGeneratedSyntax(String script, String mode, List<String> errors) {
        if (script == null || script.trim().isEmpty()) {
            errors.add("생성된 스크립트가 비어 있습니다.");
            return;
        }
        if (!script.contains("mgr -nodico -x") || !script.contains("mgr -nodico -X")) {
            errors.add("OXE 안전 실행 래퍼(mgr -nodico -x / -X) 구문 누락");
        }
        if ("create".equals(mode)) {
            if (!script.contains("EOF_OXE")) errors.add("heredoc 구분자(EOF_OXE) 누락");
            int opens = 0, closes = 0;
            for (int i = 0; i < script.length(); i++) {
                if (script.charAt(i) == '{') opens++;
                else if (script.charAt(i) == '}') closes++;
            }
            if (opens != closes) errors.add(String.format("중괄호 짝 불일치 ({=%d, }=%d)", opens, closes));
        }
        for (int i = 0; i < script.length(); i++) {
            if (script.charAt(i) > 127) {
                errors.add("스크립트 내에 비ASCII 문자가 포함되어 있습니다.");
                break;
            }
        }
    }

    private static void addParseError(NumberParseResultDto res, int start, int length, String tok, String message) {
        res.errors.add(message);
        NumberErrorSpanDto sp = new NumberErrorSpanDto();
        sp.start = start;
        sp.length = length;
        sp.token = tok;
        sp.message = message;
        res.errorSpans.add(sp);
    }

    private static String getTokenFormatError(String numStr, String requiredPrefix, int requiredLength, String fieldLabel) {
        if (requiredLength > 0 && numStr.length() != requiredLength) {
            return String.format("%s 형식이 맞지 않습니다: '%s' (%s로 시작하는 %d자리 숫자여야 함)", fieldLabel, numStr, requiredPrefix, requiredLength);
        }
        if (requiredPrefix != null && !requiredPrefix.isEmpty() && !numStr.startsWith(requiredPrefix)) {
            return String.format("%s 형식이 맞지 않습니다: '%s' (%s로 시작하는 번호여야 함)", fieldLabel, numStr, requiredPrefix);
        }
        return null;
    }

    private static String padLeftZero(long num, int width) {
        String s = Long.toString(num);
        if (s.length() >= width) return s;
        StringBuilder sb = new StringBuilder(width);
        for (int i = s.length(); i < width; i++) sb.append('0');
        sb.append(s);
        return sb.toString();
    }

    private static String safeTrim(String s) { return s == null ? "" : s.trim(); }
}
