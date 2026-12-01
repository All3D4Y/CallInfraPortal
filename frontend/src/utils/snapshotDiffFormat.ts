import { DiffEntryDto, FieldDiffDto } from '../types/portal';

export const SNAPSHOT_FIELD_LABELS: Record<string, string> = {
  firstName: '이름 (First)',
  lastName: '성 (Last)',
  userName: 'User Name (ID)',
  employeeId: '사번',
  isAgent: '상담사 여부',
  agentLogins: 'Agent Login',
  agentGroups: 'Agent Group',
  skills: '스킬 (Skills)',
  dnNumbers: '연결 내선 (DN)',
  placeGroups: '소속 Place Group',
  linkedPlaces: '연결 Place',
  dnGroups: '소속 DN Group',
  assignedPersons: '배정 상담사',
  places: '소속 Place',
  agents: '소속 상담사',
  dns: '소속 DN',
  number: '번호 (DN)',
  name: '이름',
  dnType: 'DN 유형',
  switchName: 'Switch',
  routeType: 'Route Type',
  switchSpecificType: 'Switch Specific Type',
  useOverride: 'Override 사용',
  override: 'Override',
  association: 'Association',
  loginCode: 'Login Code',
  scriptType: 'Script 유형',
  index: 'Index',
  type: '유형',
  folderPath: '폴더 경로',
  state: '상태',
  userProperties: 'Annex / 추가 속성',
};

export const DERIVED_RELATION_FIELDS = new Set([
  'linkedPlaces',
  'dnGroups',
  'placeGroups',
  'assignedPersons',
  'agentGroups',
]);

export const LIST_LIKE_FIELDS = new Set([
  'dns',
  'places',
  'agents',
  'agentLogins',
  'agentGroups',
  'dnGroups',
  'placeGroups',
  'dnNumbers',
  'linkedPlaces',
  'assignedPersons',
  'skills',
]);

export interface TokenDiffResult {
  added: string[];
  removed: string[];
}

export interface KvDiffItem {
  key: string;
  beforeVal: string;
  afterVal: string;
  kind: 'added' | 'removed' | 'changed';
}

export interface ParsedFieldDiff {
  raw: FieldDiffDto;
  field: string;
  label: string;
  isDerived: boolean;
  isPath: boolean;
  tokenDiff: TokenDiffResult | null;
  kvDiffs: KvDiffItem[] | null;
}

export function getSnapshotFieldLabel(field: string): string {
  return SNAPSHOT_FIELD_LABELS[field] || field;
}

export function computeListTokenDiff(beforeVal: string, afterVal: string): TokenDiffResult | null {
  const bParts = (beforeVal || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const aParts = (afterVal || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (bParts.length === 0 && aParts.length === 0) return null;
  const bSet = new Set(bParts);
  const aSet = new Set(aParts);
  const added = aParts.filter((x) => !bSet.has(x));
  const removed = bParts.filter((x) => !aSet.has(x));
  if (added.length === 0 && removed.length === 0) return null;
  return { added, removed };
}

export function parseUserPropertyMap(raw: string): Record<string, string> {
  const result: Record<string, string> = {};
  const text = (raw || '').trim();
  if (!text) return result;

  const chunks: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '[') depth++;
    else if (ch === ']' && depth > 0) depth--;
    else if (ch === ';' && depth === 0) {
      chunks.push(text.slice(start, i).trim());
      start = i + 1;
    }
  }
  const tail = text.slice(start).trim();
  if (tail) chunks.push(tail);

  for (const chunk of chunks) {
    if (!chunk) continue;
    const eqIdx = chunk.indexOf('=');
    if (eqIdx > 0) {
      const k = chunk.slice(0, eqIdx).trim();
      const v = chunk.slice(eqIdx + 1).trim();
      result[k] = v;
    } else {
      result[chunk] = '';
    }
  }
  return result;
}

export function computeUserPropDiff(beforeVal: string, afterVal: string): KvDiffItem[] | null {
  const bMap = parseUserPropertyMap(beforeVal);
  const aMap = parseUserPropertyMap(afterVal);
  const keys = Array.from(new Set([...Object.keys(bMap), ...Object.keys(aMap)])).sort();
  const diffs: KvDiffItem[] = [];
  for (const k of keys) {
    const hasB = Object.prototype.hasOwnProperty.call(bMap, k);
    const hasA = Object.prototype.hasOwnProperty.call(aMap, k);
    const bv = hasB ? bMap[k] : '';
    const av = hasA ? aMap[k] : '';
    if (!hasB && hasA) {
      diffs.push({ key: k, beforeVal: '', afterVal: av, kind: 'added' });
    } else if (hasB && !hasA) {
      diffs.push({ key: k, beforeVal: bv, afterVal: '', kind: 'removed' });
    } else if (bv !== av) {
      diffs.push({ key: k, beforeVal: bv, afterVal: av, kind: 'changed' });
    }
  }
  return diffs.length > 0 ? diffs : null;
}

export function parseFieldDiff(fd: FieldDiffDto): ParsedFieldDiff {
  const tokenDiff = LIST_LIKE_FIELDS.has(fd.field)
    ? computeListTokenDiff(fd.beforeVal, fd.afterVal)
    : null;
  const kvDiffs =
    fd.field === 'userProperties' ? computeUserPropDiff(fd.beforeVal, fd.afterVal) : null;
  return {
    raw: fd,
    field: fd.field,
    label: getSnapshotFieldLabel(fd.field),
    isDerived: DERIVED_RELATION_FIELDS.has(fd.field),
    isPath: fd.field === 'folderPath',
    tokenDiff,
    kvDiffs,
  };
}

export function orderFieldDiffsForDisplay(diffs: FieldDiffDto[]): ParsedFieldDiff[] {
  const parsed = diffs.map(parseFieldDiff);
  // Show direct editable attributes first, derived inverse relation attributes second
  return parsed.sort((a, b) => Number(a.isDerived) - Number(b.isDerived));
}

export function truncDiffText(val: string, max = 26): string {
  const v = (val || '').trim();
  if (!v) return '(없음)';
  return v.length <= max ? v : `${v.slice(0, max - 1)}…`;
}

export function formatFolderTail(path: string): string {
  const clean = (path || '').trim();
  if (!clean || clean === '-') return '(없음)';
  const segs = clean.split('/').filter(Boolean);
  if (segs.length <= 2) return clean;
  return `…/${segs.slice(-2).join('/')}`;
}

export function buildAddedRemovedHighlights(entry: DiffEntryDto): string[] {
  const fieldMap = new Map<string, string>();
  (entry.fieldDiffs || []).forEach((f) => {
    const v = entry.diffType === 'ADDED' ? f.afterVal : f.beforeVal;
    if (v) fieldMap.set(f.field, v);
  });

  const parts: string[] = [];
  const fn = fieldMap.get('firstName');
  const ln = fieldMap.get('lastName');
  const fullName = [ln, fn].filter(Boolean).join(' ').trim();
  if (fullName && fullName !== entry.naturalKey) {
    parts.push(`이름: ${fullName}`);
  }
  const emp = fieldMap.get('employeeId');
  if (emp && emp !== entry.naturalKey) {
    parts.push(`사번: ${emp}`);
  }
  const logins = fieldMap.get('agentLogins');
  if (logins) parts.push(`Login: ${truncDiffText(logins, 24)}`);
  const dns = fieldMap.get('dnNumbers');
  if (dns) parts.push(`내선: ${truncDiffText(dns, 24)}`);
  const folder = entry.diffType === 'ADDED' ? entry.afterFolderPath : entry.beforeFolderPath;
  if (folder && folder !== '-') {
    parts.push(`경로: ${formatFolderTail(folder)}`);
  }
  return parts;
}
