package com.gcti.portal.service;

import com.gcti.portal.dto.OxeDtos.NumberErrorSpanDto;
import com.gcti.portal.dto.OxeExtendedDtos.OxeUnifiedTokenDto;
import com.gcti.portal.dto.OxeExtendedDtos.OxeUnifiedValidateResponse;
import java.util.LinkedHashSet;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.stereotype.Service;

/**
 * Unified number specification parser & classifier for Provisioning:
 * - Delimiters: whitespace, newline, comma (,)
 * - Range operator: ~ (e.g. 31001~31010)
 * - Auto classification:
 *   - 5 digits starting with '3' -> Extension (내선, DN)
 *   - 5 digits starting with '7' -> CTI ID (Agent Login / ACD)
 */
@Service
public class OxeUnifiedService {

    private static final Pattern TOKEN_PATTERN = Pattern.compile("[^,\\r\\n\\s\\t]+");
    private static final Pattern DIGITS_ONLY = Pattern.compile("^\\d+$");
    private static final Pattern TILDE_RANGE = Pattern.compile("^(\\d+)~(\\d+)$");

    public OxeUnifiedValidateResponse validateUnified(String raw) {
        OxeUnifiedValidateResponse resp = new OxeUnifiedValidateResponse();
        if (raw == null || raw.trim().isEmpty()) {
            resp.ok = false;
            return resp;
        }

        Set<String> seenDn = new LinkedHashSet<>();
        Set<String> seenCti = new LinkedHashSet<>();

        Matcher tm = TOKEN_PATTERN.matcher(raw);
        while (tm.find()) {
            String tok = tm.group();
            int start = tm.start();
            int len = tok.length();

            if (tok.contains("~")) {
                Matcher rm = TILDE_RANGE.matcher(tok);
                if (!rm.matches()) {
                    addError(resp, start, len, tok,
                            "범위 문법 오류: '" + tok + "' ('시작~끝' 형식의 5자리 숫자여야 합니다. 예: 31001~31005)");
                    continue;
                }
                String sStr = rm.group(1);
                String eStr = rm.group(2);
                String errS = classifyError(sStr);
                if (errS != null) addError(resp, start, sStr.length(), sStr, errS);
                String errE = classifyError(eStr);
                if (errE != null) addError(resp, start + sStr.length() + 1, eStr.length(), eStr, errE);
                if (errS != null || errE != null) continue;

                if (sStr.charAt(0) != eStr.charAt(0)) {
                    addError(resp, start, len, tok,
                            "범위 유형 불일치: '" + tok + "' (내선 3XXXX와 CTI 7XXXX는 하나의 범위로 묶을 수 없습니다)");
                    continue;
                }

                int sNum = Integer.parseInt(sStr);
                int eNum = Integer.parseInt(eStr);
                if (eNum < sNum) {
                    addError(resp, start, len, tok,
                            "범위 역전 오류: '" + tok + "' (끝 번호가 시작 번호보다 작습니다)");
                    continue;
                }
                if ((eNum - sNum + 1) > 500) {
                    addError(resp, start, len, tok,
                            "단일 범위 과다: '" + tok + "' (한 번에 최대 500건까지 허용)");
                    continue;
                }

                boolean isDn = sStr.charAt(0) == '3';
                for (int n = sNum; n <= eNum; n++) {
                    String num = Integer.toString(n);
                    if (isDn) {
                        if (seenDn.add(num)) {
                            resp.dnList.add(num);
                            resp.tokens.add(new OxeUnifiedTokenDto(num, "DN"));
                        }
                    } else {
                        if (seenCti.add(num)) {
                            resp.ctiList.add(num);
                            resp.tokens.add(new OxeUnifiedTokenDto(num, "CTI"));
                        }
                    }
                }
            } else if (tok.contains("-")) {
                addError(resp, start, len, tok,
                        "범위 구분자 오류: '" + tok + "' ('-' 대신 '~'를 사용하세요. 예: 31001~31005)");
            } else if (DIGITS_ONLY.matcher(tok).matches()) {
                String err = classifyError(tok);
                if (err != null) {
                    addError(resp, start, len, tok, err);
                    continue;
                }
                if (tok.charAt(0) == '3') {
                    if (seenDn.add(tok)) {
                        resp.dnList.add(tok);
                        resp.tokens.add(new OxeUnifiedTokenDto(tok, "DN"));
                    }
                } else {
                    if (seenCti.add(tok)) {
                        resp.ctiList.add(tok);
                        resp.tokens.add(new OxeUnifiedTokenDto(tok, "CTI"));
                    }
                }
            } else {
                addError(resp, start, len, tok,
                        "형식 오류: '" + tok + "' (숫자, 쉼표, 공백, 줄바꿈 및 범위 '~'만 허용됩니다)");
            }
        }

        resp.dnRaw = String.join(" ", resp.dnList);
        resp.ctiRaw = String.join(" ", resp.ctiList);
        resp.ok = resp.errors.isEmpty() && (!resp.dnList.isEmpty() || !resp.ctiList.isEmpty());
        return resp;
    }

    private static String classifyError(String token) {
        if (token.length() != 5) {
            return "자릿수 오류: '" + token + "' (" + token.length() + "자리 — 내선 3XXXX 또는 CTI 7XXXX 5자리여야 합니다)";
        }
        char first = token.charAt(0);
        if (first != '3' && first != '7') {
            return "번호 대역 오류: '" + token + "' (3으로 시작하면 내선, 7로 시작하면 CTI ID로 인식됩니다)";
        }
        return null;
    }

    private static void addError(OxeUnifiedValidateResponse resp, int start, int len, String tok, String message) {
        resp.errors.add(message);
        NumberErrorSpanDto span = new NumberErrorSpanDto();
        span.start = start;
        span.length = len;
        span.token = tok;
        span.message = message;
        resp.errorSpans.add(span);
    }
}
