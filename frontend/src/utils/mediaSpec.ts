/**
 * Shared helpers for extension/CTI specs, IPv4 auto-increment, and Excel tab/comma pair parsing
 * used by MediaProvisionPage (녹취·STT) and UnifiedProvisionPage (통합 생성·삭제).
 */

export function isValidIpv4(ip: string): boolean {
  const s = (ip || '').trim();
  const parts = s.split('.');
  if (parts.length !== 4) return false;
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return false;
    const n = Number(p);
    if (n < 0 || n > 255) return false;
  }
  return true;
}

export function incrementIpv4(startIp: string, offset: number): string | null {
  if (!isValidIpv4(startIp)) return null;
  const parts = startIp.trim().split('.').map(Number);
  const base =
    ((parts[0] << 24) >>> 0) +
    ((parts[1] << 16) >>> 0) +
    ((parts[2] << 8) >>> 0) +
    (parts[3] >>> 0);
  const next = base + offset;
  if (next < 0 || next > 0xffffffff) return null;
  return [
    (next >>> 24) & 0xff,
    (next >>> 16) & 0xff,
    (next >>> 8) & 0xff,
    next & 0xff,
  ].join('.');
}

/**
 * Expands specs like "35018~35022 35030" or comma/newline separated values.
 */
export function expandNumberSpec(raw: string): { numbers: string[]; errors: string[] } {
  const numbers: string[] = [];
  const errors: string[] = [];
  if (!raw || !raw.trim()) return { numbers, errors };

  const seen = new Set<string>();
  const tokens = raw.split(/[,\s\r\n\t]+/).filter(Boolean);
  for (const tok of tokens) {
    const rm = /^(\d+)~(\d+)$/.exec(tok);
    if (rm) {
      const a = Number(rm[1]);
      const b = Number(rm[2]);
      if (b < a) {
        errors.push(`범위 역전 오류: ${tok}`);
        continue;
      }
      if (b - a + 1 > 500) {
        errors.push(`단일 범위 최대 500건 제한 초과: ${tok}`);
        continue;
      }
      for (let i = a; i <= b; i++) {
        const s = String(i);
        if (!seen.has(s)) {
          seen.add(s);
          numbers.push(s);
        }
      }
    } else if (/^\d+$/.test(tok)) {
      if (!seen.has(tok)) {
        seen.add(tok);
        numbers.push(tok);
      }
    } else {
      errors.push(`숫자 또는 범위(예: 35018~35022)만 입력 가능합니다: ${tok}`);
    }
  }
  return { numbers, errors };
}

export interface ExtIpPair {
  ext: string;
  ip: string;
}

/**
 * Builds ext-IP pairs either from (extSpec + startIp) or pasted multiline "ext [tab/space/comma] ip".
 */
export function buildExtIpPairsFromSpec(
  extSpec: string,
  startIp: string
): { pairs: ExtIpPair[]; errors: string[] } {
  const { numbers, errors } = expandNumberSpec(extSpec);
  const outErrors = [...errors];
  const pairs: ExtIpPair[] = [];
  if (numbers.length === 0) return { pairs, errors: outErrors };

  if (!isValidIpv4(startIp)) {
    outErrors.push('유효한 시작 VOIP IPv4 주소를 입력하세요. (예: 10.62.146.148)');
    return { pairs, errors: outErrors };
  }

  for (let i = 0; i < numbers.length; i++) {
    const ip = incrementIpv4(startIp, i);
    if (!ip) {
      outErrors.push(`IPv4 범위 초과: ${startIp} + ${i}`);
      break;
    }
    pairs.push({ ext: numbers[i], ip });
  }
  return { pairs, errors: outErrors };
}

export function parsePastedExtIpLines(raw: string): { pairs: ExtIpPair[]; errors: string[] } {
  const pairs: ExtIpPair[] = [];
  const errors: string[] = [];
  const lines = (raw || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const seenExt = new Set<string>();
  for (let i = 0; i < lines.length; i++) {
    const cols = lines[i].split(/[\t,\s]+/).filter(Boolean);
    if (cols.length < 2) {
      errors.push(`${i + 1}행: 내선과 VOIP IP 2개 열이 필요합니다 ("${lines[i]}")`);
      continue;
    }
    const ext = cols[0];
    const ip = cols[1];
    if (!/^\d{4,6}$/.test(ext)) {
      errors.push(`${i + 1}행: 내선번호 형식 오류 ("${ext}")`);
      continue;
    }
    if (!isValidIpv4(ip)) {
      errors.push(`${i + 1}행: VOIP IPv4 형식 오류 ("${ip}")`);
      continue;
    }
    if (seenExt.has(ext)) {
      errors.push(`${i + 1}행: 중복된 내선번호 ("${ext}")`);
      continue;
    }
    seenExt.add(ext);
    pairs.push({ ext, ip });
  }
  return { pairs, errors };
}
