import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ArrowUpDown,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  CreditCard,
  Edit3,
  Grid,
  GripVertical,
  Headphones,
  KeyRound,
  LayoutGrid,
  Loader2,
  Lock,
  Monitor,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Table2,
  Trash2,
  Unlink,
  User,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import { CenterSpotlightPicker } from '../components/CenterSpotlightPicker';
import { SegmentedTabs } from '../components/SegmentedTabs';
import { UnusedIdleBadge } from '../components/UnusedIdleBadge';
import {
  ApAccountPanel,
  EditableApAgentDraft,
  buildApUpdatePayloadItem,
  formatApOrgLabel,
  formatApRoleLabel,
  isApDraftDirty,
  splitClientIps,
  toEditableApDraft,
} from '../components/ApAccountPanel';
import { ApBatchEditModal, ApBatchPatchPayload } from '../components/ApBatchEditModal';
import {
  ApContextResponse,
  CustomerDto,
  MyTempPermissionStatusResponse,
  PersonBatchPayloadItem,
  PersonCheckSummary,
  PersonCreateSummary,
  PersonLoginPoolItem,
  PersonManageItem,
  UnusedResourceItemDto,
} from '../types/portal';

interface Props {
  customers: CustomerDto[];
  canManage?: boolean;
  canReadAp?: boolean;
  canUnusedRead?: boolean;
  embedded?: boolean;
  controlledCenterName?: string;
  onCenterChange?: (centerName: string) => void;
  openCreateNonce?: number;
  onBusyChange?: (busy: boolean) => void;
  onDirtyCountChange?: (count: number) => void;
  onTempGrantStateChange?: (state: { hasTempGrant: boolean; tempRemainingSec: number }) => void;
  onPersonsMutated?: () => void;
}

interface EditablePersonRow extends PersonManageItem {
  _rowKey: string;
  _origUserName: string;
  _origFirstName: string;
  _origLastName: string;
  _origEmployeeId: string;
  _origAgentLogin: string;
}

function isExistingRowDirty(p: EditablePersonRow): boolean {
  return (
    p.employeeId !== p._origEmployeeId ||
    p.userName !== p._origUserName ||
    p.firstName !== p._origFirstName ||
    p.lastName !== p._origLastName ||
    p.agentLogin !== p._origAgentLogin
  );
}

interface PresetValidationResult {
  ok: boolean;
  empIds: string[];
  names: string[];
  usingSameAsEmp: boolean;
  errors: string[];
}

interface PillSwitchProps {
  checked: boolean;
  disabled?: boolean;
  label: string;
  subLabel?: string;
  onChange: (next: boolean) => void;
}

const PillSwitch: React.FC<PillSwitchProps> = ({ checked, disabled, label, subLabel, onChange }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    disabled={disabled}
    className={`prov-switch ${checked && !disabled ? 'is-on' : ''}`}
    onClick={() => !disabled && onChange(!checked)}
  >
    <span className="prov-switch-track">
      <span className="prov-switch-thumb" />
    </span>
    <span className="prov-switch-label">{label}</span>
    {subLabel && (
      <span className="mono" style={{ fontSize: 11, opacity: 0.78 }}>
        {subLabel}
      </span>
    )}
  </button>
);

function parseManualNameList(raw: string): string[] {
  if (!raw || !raw.trim()) return [];
  return raw
    .split(/[\r\n,\t]+/)
    .map((x) => x.trim())
    .filter(Boolean);
}

function focusGridCell(gridId: 'lookup' | 'preview', r: number, c: number): boolean {
  const el = document.querySelector<HTMLElement>(
    `[data-grid-id="${gridId}"][data-grid-row="${r}"][data-grid-col="${c}"]`
  );
  if (!el || (el as HTMLInputElement).disabled) return false;
  el.focus();
  if (el instanceof HTMLInputElement) {
    el.select();
  }
  return true;
}

function handleGridCellKeyDown(
  e: React.KeyboardEvent<HTMLElement>,
  gridId: 'lookup' | 'preview',
  rowIdx: number,
  colIdx: number,
  rowCount: number,
  colCount: number
) {
  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
  const target = e.currentTarget;
  const isInput = target instanceof HTMLInputElement;

  const moveVertical = (deltaRow: number) => {
    let r = rowIdx + deltaRow;
    while (r >= 0 && r < rowCount) {
      if (focusGridCell(gridId, r, colIdx)) return;
      r += deltaRow;
    }
  };

  const moveLinear = (step: number) => {
    let total = rowIdx * colCount + colIdx + step;
    const maxTotal = rowCount * colCount;
    while (total >= 0 && total < maxTotal) {
      const nr = Math.floor(total / colCount);
      const nc = total % colCount;
      if (focusGridCell(gridId, nr, nc)) return;
      total += step;
    }
  };

  if (e.key === 'Tab') {
    e.preventDefault();
    moveLinear(e.shiftKey ? -1 : 1);
    return;
  }

  if (e.key === 'Enter') {
    if (!isInput && !e.shiftKey) return;
    e.preventDefault();
    moveVertical(e.shiftKey ? -1 : 1);
    return;
  }

  if (e.key === 'ArrowDown') {
    e.preventDefault();
    moveVertical(e.shiftKey ? -1 : 1);
    return;
  }

  if (e.key === 'ArrowUp') {
    e.preventDefault();
    moveVertical(e.shiftKey ? 1 : -1);
    return;
  }

  if (e.key === 'ArrowRight') {
    if (e.shiftKey && isInput) return;
    if (isInput) {
      const s = target.selectionStart ?? 0;
      const end = target.selectionEnd ?? 0;
      const len = target.value.length;
      if (!((s === len && end === len) || (s === 0 && end === len))) return;
    }
    e.preventDefault();
    moveLinear(e.shiftKey ? -1 : 1);
    return;
  }

  if (e.key === 'ArrowLeft') {
    if (e.shiftKey && isInput) return;
    if (isInput) {
      const s = target.selectionStart ?? 0;
      const end = target.selectionEnd ?? 0;
      const len = target.value.length;
      if (!((s === 0 && end === 0) || (s === 0 && end === len))) return;
    }
    e.preventDefault();
    moveLinear(e.shiftKey ? 1 : -1);
  }
}

function validatePresetInputs(
  prefixRaw: string,
  seqSpecRaw: string,
  lastNameRaw: string,
  manualNamesRaw: string
): PresetValidationResult {
  const errors: string[] = [];
  const prefix = prefixRaw.trim();
  const seqSpec = seqSpecRaw.trim();
  const ln = lastNameRaw.trim();

  if (!prefix) {
    errors.push('Employee ID 접두어를 입력하세요. (예: GSN, PTEST)');
  } else if (/\s/.test(prefix)) {
    errors.push('Employee ID 접두어에는 공백을 포함할 수 없습니다.');
  }

  if (!ln) {
    errors.push('Last Name(센터/소속명)을 입력하세요.');
  }

  const seqs: string[] = [];
  const seenSeq = new Set<string>();

  if (!seqSpec) {
    errors.push('번호/범위를 입력하세요. (예: 001~010 또는 001, 002)');
  } else {
    const tokens = seqSpec.split(/[,\r\n\s\t]+/).filter(Boolean);
    for (const tok of tokens) {
      if (tok.includes('~')) {
        const rm = /^(\d+)~(\d+)$/.exec(tok);
        if (!rm) {
          errors.push(`범위 문법 오류: '${tok}' ('시작~끝' 형식의 숫자여야 합니다. 예: 001~010)`);
          continue;
        }
        const sStr = rm[1];
        const eStr = rm[2];
        const s = parseInt(sStr, 10);
        const e = parseInt(eStr, 10);
        if (e < s) {
          errors.push(`범위 역전 오류: '${tok}' (끝 번호가 시작 번호보다 작습니다)`);
          continue;
        }
        if (e - s + 1 > 500) {
          errors.push(`단일 범위 과다: '${tok}' (한 번에 최대 500명 제한)`);
          continue;
        }
        const width = sStr.length;
        for (let n = s; n <= e; n++) {
          const code = String(n).padStart(width, '0');
          if (!seenSeq.has(code)) {
            seenSeq.add(code);
            seqs.push(code);
          }
        }
      } else if (tok.includes('-')) {
        errors.push(`범위 구분자 오류: '${tok}' ('-' 대신 '~'를 사용하세요. 예: 001~010)`);
      } else if (/^[A-Za-z0-9_]+$/.test(tok)) {
        if (!seenSeq.has(tok)) {
          seenSeq.add(tok);
          seqs.push(tok);
        }
      } else {
        errors.push(`잘못된 번호 토큰: '${tok}' (영문/숫자/밑줄, 쉼표·공백·줄바꿈, 범위 '~'만 허용)`);
      }
    }
  }

  const empIds = prefix && seqs.length > 0 ? seqs.map((s) => `${prefix}${s}`) : [];
  const manualList = parseManualNameList(manualNamesRaw);
  const usingSameAsEmp = manualList.length === 0;

  if (!usingSameAsEmp && empIds.length > 0 && manualList.length !== empIds.length) {
    errors.push(`직접 입력된 상담원 이름(${manualList.length}명)이 번호 개수(${empIds.length}건)와 일치해야 합니다.`);
  }

  const names = empIds.map((eid, idx) => (!usingSameAsEmp && manualList[idx] ? manualList[idx] : eid));

  return {
    ok: errors.length === 0 && empIds.length > 0,
    empIds,
    names,
    usingSameAsEmp,
    errors,
  };
}

export const PersonPage: React.FC<Props> = ({
  customers,
  canManage = true,
  canReadAp = true,
  canUnusedRead = false,
  embedded = false,
  controlledCenterName,
  onCenterChange,
  openCreateNonce,
  onBusyChange,
  onDirtyCountChange,
  onTempGrantStateChange,
  onPersonsMutated,
}) => {
  const { user } = useAuth();
  const { notify } = useToast();

  const allowedCustomers = useMemo(() => {
    if (user?.restrictToAssigned && user.role !== 'ADMIN') {
      const allowed = new Set((user.assignedCustomers || []).map((c) => c.trim().toLowerCase()));
      return customers.filter((c) => allowed.has(c.name.trim().toLowerCase()));
    }
    return customers;
  }, [customers, user]);

  // ==================== 1. Main Lookup State (기본 화면 = Person 조회) ====================
  const [customerName, setCustomerName] = useState('');
  const [tempStatus, setTempStatus] = useState<MyTempPermissionStatusResponse | null>(null);
  const [tempDeadlineMs, setTempDeadlineMs] = useState<number | null>(null);
  const [tempRemainingSec, setTempRemainingSec] = useState<number>(0);
  const [tempReqModalOpen, setTempReqModalOpen] = useState(false);
  const [tempReqReason, setTempReqReason] = useState('');
  const [tempReqMinutes, setTempReqMinutes] = useState<number>(30);
  const [tempReqBusy, setTempReqBusy] = useState(false);

  const canFullEdit = Boolean(canManage);
  const canViewAp = Boolean(canReadAp);
  const hideApOnlyForManager = Boolean(
    user && user.role !== 'ADMIN' && (user.centerScoped || user.restrictToAssigned)
  );
  const hasTempGrant = !canFullEdit && Boolean(tempStatus?.activeGrant && tempRemainingSec > 0);
  const canEditLimited = canFullEdit || hasTempGrant;
  const canEditStructural = canFullEdit;
type PersonViewMode = 'excel' | 'icon' | 'card';
type ApScopeFilter = 'all' | 'linked' | 'person_only' | 'ap_only';

interface UnifiedDisplayRow {
  kind: 'person' | 'ap_only';
  rowKey: string;
  person?: EditablePersonRow;
  apId: string;
  apDraft?: EditableApAgentDraft;
  apOrig?: EditableApAgentDraft;
}

interface PropertyModalState {
  kind: 'person' | 'ap_only';
  rowKey: string;
  originalUserName: string;
  originalEmployeeId: string;
  origFirstName: string;
  origLastName: string;
  origAgentLogin: string;
  firstName: string;
  lastName: string;
  employeeId: string;
  userName: string;
  isAgent: boolean;
  agentLogin: string;
  apId: string;
  apExpanded: boolean;
  apDraft: EditableApAgentDraft | null;
  apOrig: EditableApAgentDraft | null;
}

  const [listBusy, setListBusy] = useState(false);
  const [loadedCustomer, setLoadedCustomer] = useState('');
  const latestLoadCenterRef = useRef('');
  const [listError, setListError] = useState('');
  const [existingList, setExistingList] = useState<EditablePersonRow[]>([]);
  const [apContext, setApContext] = useState<ApContextResponse | null>(null);
  const [apLoading, setApLoading] = useState(false);
  const [apError, setApError] = useState('');
  const [apOriginals, setApOriginals] = useState<Record<string, EditableApAgentDraft>>({});
  const [apDrafts, setApDrafts] = useState<Record<string, EditableApAgentDraft>>({});
  const [apSaveBusy, setApSaveBusy] = useState(false);
  const [apScopeFilter, setApScopeFilter] = useState<ApScopeFilter>('all');
  const [apExpandedExcelKeys, setApExpandedExcelKeys] = useState<Record<string, boolean>>({});
  const [apBatchModalOpen, setApBatchModalOpen] = useState(false);
  const [apPwResetTarget, setApPwResetTarget] = useState<{ agentId: string; agentNm: string } | null>(null);
  const [apPwResetBusy, setApPwResetBusy] = useState(false);
  const [idleByAgent, setIdleByAgent] = useState<Record<string, UnusedResourceItemDto>>({});
  const [idleByExt, setIdleByExt] = useState<Record<string, UnusedResourceItemDto>>({});
  const [selectedRowKeys, setSelectedRowKeys] = useState<Record<string, boolean>>({});
  const [manageFilter, setManageFilter] = useState('');
  const [detailOpen, setDetailOpen] = useState(false);
  const [viewMode, setViewMode] = useState<PersonViewMode>('icon');
  const [propertyModal, setPropertyModal] = useState<PropertyModalState | null>(null);
  const viewFrameRef = useRef<HTMLDivElement | null>(null);
  const marqueeCleanupRef = useRef<(() => void) | null>(null);
  const lastMarqueeEndedAtRef = useRef<number>(0);
  const [marqueeRect, setMarqueeRect] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleteIncludeAp, setDeleteIncludeAp] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [manageBusy, setManageBusy] = useState(false);

  // ==================== 2. Registration Modal State (팝업 + Progressive Disclosure) ====================
  const [createOpen, setCreateOpen] = useState(false);
  const [regCustomerName, setRegCustomerName] = useState('');
  const [regCustSearch, setRegCustSearch] = useState('');
  const [changingRegCenter, setChangingRegCenter] = useState(false);
  const [regStep, setRegStep] = useState<'preset' | 'preview'>('preset');

  // Preset step fields
  const [prefix, setPrefix] = useState('');
  const [seqSpec, setSeqSpec] = useState('');
  const [lastName, setLastName] = useState('');
  const [isAgentRule, setIsAgentRule] = useState(true);
  const [manualNames, setManualNames] = useState('');
  const [namePopupOpen, setNamePopupOpen] = useState(false);
  const [nameDraft, setNameDraft] = useState('');

  // Preview step state (Config options + execution live inside preview!)
  const [staging, setStaging] = useState<PersonBatchPayloadItem[]>([]);
  const [doGeneral, setDoGeneral] = useState(true);
  const [doAgentLogin, setDoAgentLogin] = useState(true);
  const [previewCheckBusy, setPreviewCheckBusy] = useState(false);
  const [checkSummary, setCheckSummary] = useState<PersonCheckSummary | null>(null);
  const [createBusy, setCreateBusy] = useState(false);
  const [createResult, setCreateResult] = useState<PersonCreateSummary | null>(null);

  // Lookup table drag-to-select rows ref
  const rowDragRef = useRef<'select' | 'deselect' | null>(null);

  // Agent Login Picker sub-popup (used for BOTH registration gallery distribution & lookup row(s) change/delete)
  const [loginPickerContext, setLoginPickerContext] = useState<
    | { mode: 'distribute' }
    | {
        mode: 'editRows';
        centerName: string;
        applyToProperty?: boolean;
        targets: { rowKey: string; label: string; userName: string; origLogins: string[] }[];
      }
    | null
  >(null);
  const [focusedTargetKey, setFocusedTargetKey] = useState<string | null>(null);
  const [draftRowLogins, setDraftRowLogins] = useState<Record<string, string>>({});
  const [loginPoolBusy, setLoginPoolBusy] = useState(false);
  const [loginPoolError, setLoginPoolError] = useState('');
  const [loginPool, setLoginPool] = useState<PersonLoginPoolItem[]>([]);
  const [showUsedInGallery, setShowUsedInGallery] = useState(false);
  const [pickedLogins, setPickedLogins] = useState<string[]>([]);
  const galleryDragRef = useRef<'select' | 'deselect' | null>(null);

  // Registration preview drag-and-drop swap state
  const [dragLoginRowIdx, setDragLoginRowIdx] = useState<number | null>(null);
  const [dropTargetRowIdx, setDropTargetRowIdx] = useState<number | null>(null);

  useEffect(() => {
    const clearDrag = () => {
      galleryDragRef.current = null;
      rowDragRef.current = null;
    };
    window.addEventListener('pointerup', clearDrag);
    window.addEventListener('pointercancel', clearDrag);
    return () => {
      window.removeEventListener('pointerup', clearDrag);
      window.removeEventListener('pointercancel', clearDrag);
      marqueeCleanupRef.current?.();
    };
  }, []);

  const filteredRegCustomers = useMemo(() => {
    const q = regCustSearch.trim().toLowerCase();
    return q
      ? allowedCustomers.filter(
          (c) => c.name.toLowerCase().includes(q) || (c.floor || '').toLowerCase().includes(q)
        )
      : allowedCustomers;
  }, [allowedCustomers, regCustSearch]);

  const selectedCustomer = useMemo(
    () => allowedCustomers.find((c) => c.name === customerName) || null,
    [allowedCustomers, customerName]
  );

  type PersonSortKey = 'employeeId' | 'userName' | 'firstName' | 'lastName' | 'isAgent' | 'agentLogin' | 'idleDays';
  const [sortKey, setSortKey] = useState<PersonSortKey | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const handleToggleSort = (key: PersonSortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'idleDays' ? 'desc' : 'asc');
    }
  };

  const resolveRowIdle = (row: UnifiedDisplayRow): UnusedResourceItemDto | null => {
    if (!canUnusedRead) return null;
    const keys: string[] = [];
    if (row.apDraft?.agentId) keys.push(row.apDraft.agentId);
    if (row.apId) keys.push(row.apId);
    if (row.person?.employeeId) keys.push(row.person.employeeId);
    if (row.person?.userName) keys.push(row.person.userName);
    if (row.person?.agentLogin) keys.push(row.person.agentLogin);
    if (row.apDraft?.agentCtiId) keys.push(row.apDraft.agentCtiId);
    for (const k of keys) {
      const hit = idleByAgent[k.trim().toLowerCase()];
      if (hit) return hit;
    }
    if (row.apDraft?.agentDN && idleByExt[row.apDraft.agentDN]) {
      return idleByExt[row.apDraft.agentDN];
    }
    return null;
  };

  useEffect(() => {
    setSortKey(null);
    setSortDir('asc');
    setManageFilter('');
    setDetailOpen(false);
    setApScopeFilter('all');
    setApExpandedExcelKeys({});
  }, [customerName]);

  const hasActiveDetail = manageFilter.trim().length > 0 || sortKey !== null || apScopeFilter !== 'all';

  const apIdLookup = useMemo(() => {
    const m = new Map<string, string>();
    Object.keys(apOriginals).forEach((id) => {
      const k = id.trim().toLowerCase();
      if (k && !m.has(k)) m.set(k, id);
    });
    return m;
  }, [apOriginals]);

  const unifiedRows = useMemo<UnifiedDisplayRow[]>(() => {
    const matchedApIds = new Set<string>();
    const out: UnifiedDisplayRow[] = [];
    existingList.forEach((p) => {
      const empKey = (p._origEmployeeId || p.employeeId || '').trim().toLowerCase();
      const userKey = (p._origUserName || p.userName || '').trim().toLowerCase();
      const matchedId = canViewAp
        ? (empKey ? apIdLookup.get(empKey) : undefined) || (userKey ? apIdLookup.get(userKey) : undefined) || ''
        : '';
      if (matchedId) matchedApIds.add(matchedId);
      out.push({
        kind: 'person',
        rowKey: p._rowKey,
        person: p,
        apId: matchedId,
        apDraft: matchedId ? apDrafts[matchedId] : undefined,
        apOrig: matchedId ? apOriginals[matchedId] : undefined,
      });
    });
    if (canViewAp && !hideApOnlyForManager) {
      Object.keys(apOriginals).forEach((id) => {
        if (matchedApIds.has(id)) return;
        const apDraft = apDrafts[id] || apOriginals[id];
        out.push({
          kind: 'ap_only',
          rowKey: `ap_only__${id}`,
          apId: id,
          apDraft,
          apOrig: apOriginals[id],
        });
      });
    }
    return out;
  }, [existingList, apIdLookup, apDrafts, apOriginals, canViewAp, hideApOnlyForManager]);

  const scopeCounts = useMemo(() => {
    let linked = 0;
    let personOnly = 0;
    let apOnly = 0;
    unifiedRows.forEach((r) => {
      if (r.kind === 'ap_only') apOnly++;
      else if (r.apId) linked++;
      else personOnly++;
    });
    return { all: unifiedRows.length, linked, personOnly, apOnly };
  }, [unifiedRows]);

  const filteredUnifiedRows = useMemo(() => {
    const scoped = unifiedRows.filter((r) => {
      if (apScopeFilter === 'linked') return r.kind === 'person' && Boolean(r.apId);
      if (apScopeFilter === 'person_only') return r.kind === 'person' && !r.apId;
      if (apScopeFilter === 'ap_only') return r.kind === 'ap_only';
      return true;
    });
    const q = manageFilter.trim().toLowerCase();
    const orgs = apContext?.orgs || [];
    const roles = apContext?.roles || [];
    const base = !q
      ? scoped
      : scoped.filter((r) => {
          const p = r.person;
          const a = r.apDraft;
          if (p) {
            if (
              p.userName.toLowerCase().includes(q) ||
              p.employeeId.toLowerCase().includes(q) ||
              p.firstName.toLowerCase().includes(q) ||
              p.lastName.toLowerCase().includes(q) ||
              p.agentLogin.toLowerCase().includes(q)
            ) {
              return true;
            }
          }
          if (a) {
            const orgLbl = formatApOrgLabel(orgs, a.orgId, a.agentPg).toLowerCase();
            const roleLbl = formatApRoleLabel(roles, a.roleId, a.role).toLowerCase();
            if (
              a.agentId.toLowerCase().includes(q) ||
              a.agentNm.toLowerCase().includes(q) ||
              a.agentDN.toLowerCase().includes(q) ||
              a.agentCtiId.toLowerCase().includes(q) ||
              a.clientIpText.toLowerCase().includes(q) ||
              orgLbl.includes(q) ||
              roleLbl.includes(q)
            ) {
              return true;
            }
          }
          return false;
        });
    if (!sortKey) return base;
    const dir = sortDir === 'asc' ? 1 : -1;
    const readSortField = (r: UnifiedDisplayRow, k: PersonSortKey): string => {
      if (r.kind === 'person' && r.person) {
        if (k === 'employeeId') return r.person.employeeId || '';
        if (k === 'userName') return r.person.userName || '';
        if (k === 'firstName') return r.person.firstName || '';
        if (k === 'lastName') return r.person.lastName || '';
        if (k === 'agentLogin') return r.person.agentLogin || '';
      }
      if (r.apDraft) {
        if (k === 'employeeId') return r.apDraft.agentId || '';
        if (k === 'userName') return r.apDraft.agentNm || '';
        if (k === 'firstName') return r.apDraft.agentNm || '';
        if (k === 'lastName') return formatApOrgLabel(orgs, r.apDraft.orgId, r.apDraft.agentPg);
        if (k === 'agentLogin') return r.apDraft.agentCtiId || '';
      }
      return '';
    };
    return [...base].sort((a, b) => {
      if (sortKey === 'isAgent') {
        const score = (x: UnifiedDisplayRow) => (x.kind === 'ap_only' ? 0 : x.person?.isAgent ? 2 : 1);
        const diff = (score(b) - score(a)) * dir;
        if (diff !== 0) return diff;
      } else if (sortKey === 'idleDays') {
        const ia = resolveRowIdle(a);
        const ib = resolveRowIdle(b);
        if (!ia && ib) return 1;
        if (ia && !ib) return -1;
        if (ia && ib) {
          const diff = (ia.idleDays - ib.idleDays) * dir;
          if (diff !== 0) return diff;
        }
      } else {
        const av = readSortField(a, sortKey).trim();
        const bv = readSortField(b, sortKey).trim();
        if (!av && bv) return 1;
        if (av && !bv) return -1;
        if (av && bv) {
          const cmp = av.localeCompare(bv, 'ko', { numeric: true, sensitivity: 'base' }) * dir;
          if (cmp !== 0) return cmp;
        }
      }
      return readSortField(a, 'employeeId').localeCompare(readSortField(b, 'employeeId'), 'ko', {
        numeric: true,
        sensitivity: 'base',
      });
    });
  }, [unifiedRows, apScopeFilter, manageFilter, sortKey, sortDir, apContext?.orgs, apContext?.roles, canUnusedRead, idleByAgent, idleByExt]);

  const filteredExisting = useMemo(
    () => filteredUnifiedRows.filter((r) => r.kind === 'person' && r.person).map((r) => r.person!),
    [filteredUnifiedRows]
  );

  const renderSortTh = (label: string, key: PersonSortKey, style?: React.CSSProperties) => {
    const active = sortKey === key;
    return (
      <th
        className={`sortable-th${active ? ' is-sorted' : ''}`}
        style={style}
        onClick={() => handleToggleSort(key)}
        title={
          active
            ? `${label} ${sortDir === 'asc' ? '오름차순 (클릭 시 내림차순)' : '내림차순 (클릭 시 오름차순)'}`
            : `${label} 기준 정렬`
        }
      >
        <span className="sortable-th-inner">
          <span>{label}</span>
          {active ? (
            sortDir === 'asc' ? (
              <ArrowUp size={12} className="sortable-th-icon" />
            ) : (
              <ArrowDown size={12} className="sortable-th-icon" />
            )
          ) : (
            <ArrowUpDown size={11} className="sortable-th-icon" />
          )}
        </span>
      </th>
    );
  };

  const selectedUnifiedRows = useMemo(
    () => unifiedRows.filter((r) => selectedRowKeys[r.rowKey]),
    [unifiedRows, selectedRowKeys]
  );

  const selectedExistingRows = useMemo(
    () => selectedUnifiedRows.filter((r) => r.kind === 'person' && r.person).map((r) => r.person!),
    [selectedUnifiedRows]
  );

  const selectedExistingAgentRows = useMemo(
    () => selectedExistingRows.filter((p) => p.isAgent),
    [selectedExistingRows]
  );

  const selectedApIds = useMemo(
    () => Array.from(new Set(selectedUnifiedRows.map((r) => r.apId).filter(Boolean))),
    [selectedUnifiedRows]
  );

  const selectedApOnlyIds = useMemo(
    () => selectedUnifiedRows.filter((r) => r.kind === 'ap_only' && r.apId).map((r) => r.apId),
    [selectedUnifiedRows]
  );

  const selectedLinkedApIds = useMemo(
    () => Array.from(new Set(selectedUnifiedRows.filter((r) => r.kind === 'person' && r.apId).map((r) => r.apId))),
    [selectedUnifiedRows]
  );

  const setRowChecked = (rowKey: string, checked: boolean) => {
    setSelectedRowKeys((prev) => {
      if (checked && prev[rowKey]) return prev;
      if (!checked && !prev[rowKey]) return prev;
      const next = { ...prev };
      if (checked) next[rowKey] = true;
      else delete next[rowKey];
      return next;
    });
  };

  // Auto-select single center (standalone mode) or sync from parent wrapper (embedded mode)
  useEffect(() => {
    if (embedded) {
      setCustomerName(controlledCenterName || '');
      return;
    }
    if (!customerName && allowedCustomers.length === 1) {
      setCustomerName(allowedCustomers[0].name);
    }
  }, [embedded, controlledCenterName, allowedCustomers, customerName]);

  const prevOpenCreateNonceRef = useRef(openCreateNonce || 0);
  useEffect(() => {
    if (openCreateNonce && openCreateNonce !== prevOpenCreateNonceRef.current) {
      prevOpenCreateNonceRef.current = openCreateNonce;
      openCreateModal();
    }
  }, [openCreateNonce]);

  const loadPersons = async (cname: string): Promise<EditablePersonRow[]> => {
    if (!cname) {
      latestLoadCenterRef.current = '';
      setLoadedCustomer('');
      setExistingList([]);
      setListError('');
      setSelectedRowKeys({});
      return [];
    }
    latestLoadCenterRef.current = cname;
    setListBusy(true);
    setListError('');
    try {
      const res = await api.listPersons(cname);
      if (latestLoadCenterRef.current !== cname) return [];
      const rows: EditablePersonRow[] = (res.items || []).map((p, idx) => ({
        ...p,
        _rowKey: `${p.userName}__${idx}`,
        _origUserName: p.userName,
        _origFirstName: p.firstName,
        _origLastName: p.lastName,
        _origEmployeeId: p.employeeId,
        _origAgentLogin: p.agentLogin,
      }));
      setExistingList(rows);
      setSelectedRowKeys({});
      setLoadedCustomer(cname);
      return rows;
    } catch (e: any) {
      if (latestLoadCenterRef.current !== cname) return [];
      setExistingList([]);
      setListError(e.message || 'Person 목록을 불러오지 못했습니다.');
      setLoadedCustomer(cname);
      return [];
    } finally {
      if (latestLoadCenterRef.current === cname) {
        setListBusy(false);
      }
    }
  };

  const loadApContext = async (cname: string) => {
    if (!cname || !canViewAp) {
      setApContext(null);
      setApError('');
      setApOriginals({});
      setApDrafts({});
      setApLoading(false);
      return;
    }
    setApLoading(true);
    setApError('');
    try {
      const res = await api.getApContext(cname);
      if (latestLoadCenterRef.current !== cname) return;
      setApContext(res);
      if (!res.ok && res.supported && res.error) {
        setApError(res.error);
      }
      const origMap: Record<string, EditableApAgentDraft> = {};
      const draftMap: Record<string, EditableApAgentDraft> = {};
      if (res.supported && res.ok) {
        (res.existingAgents || []).forEach((a) => {
          if (!a.agentId) return;
          const d = toEditableApDraft(a);
          origMap[a.agentId] = d;
          draftMap[a.agentId] = {
            ...d,
            agentSkill: [...d.agentSkill],
            miniDashboardViewList: [...d.miniDashboardViewList],
            callNumber: [...d.callNumber],
            tenantCdList: [...d.tenantCdList],
            brandCdList: [...d.brandCdList],
          };
        });
      }
      setApOriginals(origMap);
      setApDrafts(draftMap);
      setApExpandedExcelKeys({});
    } catch (e: any) {
      if (latestLoadCenterRef.current !== cname) return;
      setApContext(null);
      setApOriginals({});
      setApDrafts({});
      setApError(e.message || 'AP 계정 목록 조회 실패');
    } finally {
      if (latestLoadCenterRef.current === cname) {
        setApLoading(false);
      }
    }
  };

  const dirtyRows = useMemo(
    () => existingList.filter((p) => isExistingRowDirty(p)),
    [existingList]
  );
  const dirtyCount = dirtyRows.length;

  const apDirtyIds = useMemo(
    () => Object.keys(apOriginals).filter((id) => isApDraftDirty(apDrafts[id], apOriginals[id])),
    [apOriginals, apDrafts]
  );
  const apDirtyCount = apDirtyIds.length;

  useEffect(() => {
    onBusyChange?.(listBusy || manageBusy || apSaveBusy || apPwResetBusy);
  }, [listBusy, manageBusy, apSaveBusy, apPwResetBusy, onBusyChange]);

  useEffect(() => {
    onDirtyCountChange?.(dirtyCount + apDirtyCount);
  }, [dirtyCount, apDirtyCount, onDirtyCountChange]);

  useEffect(() => {
    onTempGrantStateChange?.({ hasTempGrant, tempRemainingSec });
  }, [hasTempGrant, tempRemainingSec, onTempGrantStateChange]);

  useEffect(() => {
    if (!canUnusedRead || !loadedCustomer) {
      setIdleByAgent({});
      setIdleByExt({});
      return;
    }
    api
      .lookupUnusedMap({ customerName: loadedCustomer })
      .then((res) => {
        setIdleByAgent(res.byAgent || {});
        setIdleByExt(res.byExt || {});
      })
      .catch(() => {});
  }, [canUnusedRead, loadedCustomer]);

  const updateExistingRow = (rowKey: string, patch: Partial<EditablePersonRow>) => {
    if (!canEditLimited) return;
    const cur = existingList.find((x) => x._rowKey === rowKey);
    if (!cur) return;
    const safePatch: Partial<EditablePersonRow> = canEditStructural
      ? patch
      : {
          ...(patch.firstName !== undefined ? { firstName: patch.firstName } : {}),
          ...(patch.userName !== undefined ? { userName: patch.userName } : {}),
        };
    if (Object.keys(safePatch).length === 0) return;
    const updated = { ...cur, ...safePatch };
    const dirty = isExistingRowDirty(updated);
    setExistingList((list) => list.map((x) => (x._rowKey === rowKey ? updated : x)));
    if (canEditStructural) {
      setSelectedRowKeys((prev) => {
        const next = { ...prev };
        if (dirty) next[rowKey] = true;
        else delete next[rowKey];
        return next;
      });
    }
  };

  const loadTempStatus = async (cname: string) => {
    if (canFullEdit || !cname) {
      setTempStatus(null);
      setTempDeadlineMs(null);
      setTempRemainingSec(0);
      return;
    }
    try {
      const res = await api.getTempPermMyStatus(cname);
      setTempStatus(res);
      if (res.activeGrant && res.activeGrant.remainingSeconds > 0) {
        setTempDeadlineMs(Date.now() + res.activeGrant.remainingSeconds * 1000);
        setTempRemainingSec(res.activeGrant.remainingSeconds);
      } else {
        setTempDeadlineMs(null);
        setTempRemainingSec(0);
      }
      if (res.durationPresets && res.durationPresets.length > 0 && !res.durationPresets.includes(tempReqMinutes)) {
        setTempReqMinutes(res.durationPresets.includes(30) ? 30 : res.durationPresets[0]);
      }
    } catch {
      // Ignore silent background sync errors
    }
  };

  useEffect(() => {
    if (customerName) {
      loadPersons(customerName);
      if (canViewAp) {
        loadApContext(customerName);
      } else {
        setApContext(null);
        setApError('');
        setApOriginals({});
        setApDrafts({});
        setApLoading(false);
      }
      loadTempStatus(customerName);
    } else {
      latestLoadCenterRef.current = '';
      setLoadedCustomer('');
      setExistingList([]);
      setListError('');
      setApContext(null);
      setApError('');
      setApOriginals({});
      setApDrafts({});
      setTempStatus(null);
      setTempDeadlineMs(null);
      setTempRemainingSec(0);
    }
  }, [customerName, canFullEdit, canViewAp]);

  // 1-second local countdown for active temporary permission
  useEffect(() => {
    if (!tempDeadlineMs || canFullEdit) return;
    const tick = () => {
      const sec = Math.max(0, Math.ceil((tempDeadlineMs - Date.now()) / 1000));
      setTempRemainingSec(sec);
      if (sec <= 0) {
        setTempDeadlineMs(null);
        if (customerName) {
          loadTempStatus(customerName);
        }
        notify('임시 수정 권한 시간이 만료되었습니다.', 'warn');
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [tempDeadlineMs, canFullEdit, customerName]);

  // Lightweight background status poll while request is pending or active (picks up approval/extension/revoke live)
  useEffect(() => {
    if (canFullEdit || !customerName) return;
    if (!tempStatus?.pendingRequest && !tempStatus?.activeGrant) return;
    const id = window.setInterval(() => {
      loadTempStatus(customerName);
    }, 12000);
    return () => window.clearInterval(id);
  }, [canFullEdit, customerName, Boolean(tempStatus?.pendingRequest), Boolean(tempStatus?.activeGrant)]);

  const handleSubmitTempRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerName || !tempReqReason.trim()) {
      return notify('요청 사유를 입력하세요.', 'warn');
    }
    setTempReqBusy(true);
    try {
      await api.createTempPermRequest({
        customerName,
        reason: tempReqReason.trim(),
        requestedMinutes: tempReqMinutes,
      });
      setTempReqModalOpen(false);
      setTempReqReason('');
      await loadTempStatus(customerName);
      notify('임시 수정 권한 요청이 등록되었습니다. 관리자 승인 시 First / User Name 수정이 활성화됩니다.', 'ok');
    } catch (err: any) {
      notify(err.message || '요청 등록 실패', 'err');
    } finally {
      setTempReqBusy(false);
    }
  };

  const handleCancelPendingTempRequest = async () => {
    const reqId = tempStatus?.pendingRequest?.id;
    if (!reqId) return;
    setTempReqBusy(true);
    try {
      await api.cancelTempPermRequest(reqId);
      await loadTempStatus(customerName);
      notify('대기 중인 임시 수정 권한 요청을 취소했습니다.', 'info');
    } catch (err: any) {
      notify(err.message || '요청 취소 실패', 'err');
    } finally {
      setTempReqBusy(false);
    }
  };

  const formatCountdown = (totalSec: number) => {
    const s = Math.max(0, Math.floor(totalSec));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const rem = s % 60;
    if (h > 0) {
      return `${h}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
    }
    return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  };

  const formatPresetDuration = (mins: number) =>
    mins >= 60 && mins % 60 === 0 ? `${mins / 60}시간` : `${mins}분`;

  const handleUpdateExisting = async () => {
    const targets = dirtyRows.length > 0 ? dirtyRows : selectedExistingRows;
    if (!customerName || targets.length === 0) return;
    if (!canEditLimited) {
      notify('수정 권한이 없습니다. 임시 수정 권한을 요청해 승인을 받으세요.', 'warn');
      return;
    }
    setManageBusy(true);
    try {
      const payload = targets.map((p) =>
        canFullEdit
          ? {
              originalUserName: p._origUserName,
              originalEmployeeId: p._origEmployeeId,
              userName: p.userName,
              firstName: p.firstName,
              lastName: p.lastName,
              employeeId: p.employeeId,
              isAgent: p.isAgent,
              agentLogin: p.agentLogin,
              updateGeneral: true,
              updateAgentLogin: p.isAgent,
            }
          : {
              originalUserName: p._origUserName,
              originalEmployeeId: p._origEmployeeId,
              userName: p.userName,
              firstName: p.firstName,
              lastName: p._origLastName,
              employeeId: p._origEmployeeId,
              isAgent: p.isAgent,
              agentLogin: p._origAgentLogin,
              updateGeneral: true,
              updateAgentLogin: false,
            }
      );
      const res = await api.updatePersons(customerName, payload);
      notify(
        `Person 저장 완료 (${res.updatedItems.length}건${res.failed.length > 0 ? `, 실패 ${res.failed.length}건` : ''})`,
        res.failed.length === 0 ? 'ok' : 'warn'
      );
      await loadPersons(customerName);
      onPersonsMutated?.();
      if (!canFullEdit) await loadTempStatus(customerName);
    } catch (e: any) {
      notify(e.message, 'err');
      if (!canFullEdit) await loadTempStatus(customerName);
    } finally {
      setManageBusy(false);
    }
  };

  const handleDiscardDirtyChanges = () => {
    if (dirtyCount === 0) return;
    setExistingList((list) =>
      list.map((p) => ({
        ...p,
        userName: p._origUserName,
        firstName: p._origFirstName,
        lastName: p._origLastName,
        employeeId: p._origEmployeeId,
        agentLogin: p._origAgentLogin,
      }))
    );
    setSelectedRowKeys((prev) => {
      const next = { ...prev };
      existingList.forEach((p) => {
        if (isExistingRowDirty(p)) delete next[p._rowKey];
      });
      return next;
    });
    notify('Person 미저장 변경 사항을 원래대로 되돌렸습니다.', 'info');
  };

  const updateApDraft = (agentId: string, next: EditableApAgentDraft) => {
    if (!canEditStructural || !agentId) return;
    setApDrafts((prev) => ({ ...prev, [agentId]: next }));
  };

  const resetApDraftRow = (agentId: string) => {
    const orig = apOriginals[agentId];
    if (!orig) return;
    setApDrafts((prev) => ({
      ...prev,
      [agentId]: {
        ...orig,
        agentSkill: [...orig.agentSkill],
        miniDashboardViewList: [...orig.miniDashboardViewList],
        callNumber: [...orig.callNumber],
        tenantCdList: [...orig.tenantCdList],
        brandCdList: [...orig.brandCdList],
      },
    }));
  };

  const handleSaveApChanges = async () => {
    if (!customerName || apDirtyIds.length === 0 || !canEditStructural) return;
    const cap = apContext?.capabilities;
    for (const id of apDirtyIds) {
      const d = apDrafts[id];
      if (!d) continue;
      if (!d.agentNm.trim()) {
        notify(`[${id}] AP 사용자명을 입력하세요.`, 'warn');
        return;
      }
      if (cap?.dnRequired && !d.agentDN.trim()) {
        notify(`[${id}] 이 AP는 내선번호 입력이 필수입니다.`, 'warn');
        return;
      }
      if (cap?.clientIpRequired && splitClientIps(d.clientIpText).length === 0) {
        notify(`[${id}] 이 AP는 상담석 IP 입력이 필수입니다.`, 'warn');
        return;
      }
    }
    setApSaveBusy(true);
    try {
      const items = apDirtyIds
        .map((id) => apDrafts[id])
        .filter((d): d is EditableApAgentDraft => Boolean(d))
        .map((d) => buildApUpdatePayloadItem(d));
      const res = await api.batchUpdateApAgents({ customerName, items });
      const failMsgs = (res.results || [])
        .filter((r) => !r.ok)
        .map((r) => `${r.agentId}: ${r.message}`);
      notify(
        failMsgs.length === 0
          ? `AP 계정 저장 완료 (${res.createdCount}명${res.ctiCreatedCount > 0 ? ` · 신규 CTI ${res.ctiCreatedCount}건` : ''})`
          : `AP 저장 완료 ${res.createdCount}명 · 실패 ${res.failedCount}명 (${failMsgs[0]})`,
        res.failedCount === 0 ? 'ok' : 'warn'
      );
      await loadApContext(customerName);
      setPropertyModal((prev) => (prev?.apId ? null : prev));
    } catch (e: any) {
      notify(e.message || 'AP 계정 저장 실패', 'err');
    } finally {
      setApSaveBusy(false);
    }
  };

  const handleDiscardApChanges = () => {
    if (apDirtyCount === 0) return;
    const restored: Record<string, EditableApAgentDraft> = {};
    Object.keys(apOriginals).forEach((id) => {
      const orig = apOriginals[id];
      restored[id] = {
        ...orig,
        agentSkill: [...orig.agentSkill],
        miniDashboardViewList: [...orig.miniDashboardViewList],
        callNumber: [...orig.callNumber],
        tenantCdList: [...orig.tenantCdList],
        brandCdList: [...orig.brandCdList],
      };
    });
    setApDrafts(restored);
    notify('AP 미저장 변경 사항을 원래대로 되돌렸습니다.', 'info');
  };

  const handleApplyApBatchPatch = (patch: ApBatchPatchPayload) => {
    if (!canEditStructural || selectedApIds.length === 0) return;
    setApDrafts((prev) => {
      const next = { ...prev };
      selectedApIds.forEach((id) => {
        const cur = next[id];
        if (!cur) return;
        const nextSkills = patch.applyPhone
          ? patch.phoneOn
            ? Array.from(new Set(['p', ...cur.agentSkill]))
            : cur.agentSkill.filter((s) => s !== 'p')
          : cur.agentSkill;
        next[id] = {
          ...cur,
          ...(patch.applyCenterTeam
            ? { centerId: patch.centerId, orgId: patch.orgId, agentPg: patch.agentPg }
            : {}),
          ...(patch.applyRole ? { roleId: patch.roleId, role: patch.role } : {}),
          agentSkill: nextSkills,
          ...(patch.applyDynamicOut ? { isDynamicOut: patch.isDynamicOut } : {}),
        };
      });
      return next;
    });
    setApBatchModalOpen(false);
    notify(`선택 ${selectedApIds.length}명의 AP 설정을 미리보기에 반영했습니다. 상단 'AP 저장' 버튼으로 적용하세요.`, 'info');
  };

  const handleExecuteResetApPassword = async () => {
    if (!customerName || !apPwResetTarget || !canEditStructural) return;
    setApPwResetBusy(true);
    try {
      const res = await api.resetApAgentPassword(customerName, apPwResetTarget.agentId);
      notify(
        `[${apPwResetTarget.agentId}] ${res.message}`,
        res.ok ? 'ok' : 'err'
      );
      if (res.ok) setApPwResetTarget(null);
    } catch (e: any) {
      notify(e.message || 'AP 비밀번호 초기화 실패', 'err');
    } finally {
      setApPwResetBusy(false);
    }
  };

  // ==================== CM & AP Properties Modal Helpers (Local Preview Only) ====================
  const openPropertyModal = (row: UnifiedDisplayRow) => {
    if (row.kind === 'ap_only' && row.apDraft) {
      const d = row.apDraft;
      const o = row.apOrig || d;
      setPropertyModal({
        kind: 'ap_only',
        rowKey: row.rowKey,
        originalUserName: d.agentNm,
        originalEmployeeId: d.agentId,
        origFirstName: '',
        origLastName: '',
        origAgentLogin: d.agentCtiId,
        firstName: '',
        lastName: '',
        employeeId: d.agentId,
        userName: d.agentNm,
        isAgent: false,
        agentLogin: d.agentCtiId,
        apId: row.apId,
        apExpanded: true,
        apDraft: { ...d, agentSkill: [...d.agentSkill], miniDashboardViewList: [...d.miniDashboardViewList], callNumber: [...d.callNumber], tenantCdList: [...d.tenantCdList], brandCdList: [...d.brandCdList] },
        apOrig: o,
      });
      return;
    }
    const p = row.person!;
    const apD = row.apDraft;
    const apO = row.apOrig || apD || null;
    const apHasDirty = Boolean(apD && apO && isApDraftDirty(apD, apO));
    setPropertyModal({
      kind: 'person',
      rowKey: p._rowKey,
      originalUserName: p._origUserName,
      originalEmployeeId: p._origEmployeeId,
      origFirstName: p._origFirstName,
      origLastName: p._origLastName,
      origAgentLogin: p._origAgentLogin,
      firstName: p.firstName,
      lastName: p.lastName,
      employeeId: p.employeeId,
      userName: p.userName,
      isAgent: p.isAgent,
      agentLogin: p.agentLogin,
      apId: row.apId,
      apExpanded: apHasDirty,
      apDraft: apD
        ? { ...apD, agentSkill: [...apD.agentSkill], miniDashboardViewList: [...apD.miniDashboardViewList], callNumber: [...apD.callNumber], tenantCdList: [...apD.tenantCdList], brandCdList: [...apD.brandCdList] }
        : null,
      apOrig: apO,
    });
  };

  const propertyModalPersonDirty = useMemo(() => {
    if (!propertyModal || propertyModal.kind === 'ap_only') return false;
    return (
      propertyModal.firstName !== propertyModal.origFirstName ||
      propertyModal.lastName !== propertyModal.origLastName ||
      propertyModal.employeeId !== propertyModal.originalEmployeeId ||
      propertyModal.userName !== propertyModal.originalUserName ||
      propertyModal.agentLogin !== propertyModal.origAgentLogin
    );
  }, [propertyModal]);

  const propertyModalApDirty = useMemo(() => {
    if (!propertyModal || !propertyModal.apDraft || !propertyModal.apOrig) return false;
    return isApDraftDirty(propertyModal.apDraft, propertyModal.apOrig);
  }, [propertyModal]);

  const propertyModalDirty = propertyModalPersonDirty || propertyModalApDirty;

  const propertyModalValidation = useMemo(() => {
    if (!propertyModal) return { ok: false, message: '' };
    if (propertyModal.kind === 'person') {
      if (canEditLimited && !propertyModal.firstName.trim()) return { ok: false, message: 'First Name을 입력하세요.' };
      if (canEditStructural && !propertyModal.lastName.trim()) return { ok: false, message: 'Last Name을 입력하세요.' };
      if (canEditStructural && !propertyModal.employeeId.trim()) return { ok: false, message: 'Employee ID를 입력하세요.' };
      if (canEditLimited && !propertyModal.userName.trim()) return { ok: false, message: 'User Name을 입력하세요.' };
    } else if (propertyModal.apDraft && canEditStructural) {
      if (!propertyModal.apDraft.agentNm.trim()) return { ok: false, message: 'AP 사용자명을 입력하세요.' };
    }
    return { ok: true, message: '' };
  }, [propertyModal, canEditLimited, canEditStructural]);

  const handleConfirmPropertyModal = () => {
    if (!propertyModal) return;
    if (propertyModal.kind === 'ap_only') {
      if (canEditStructural && propertyModal.apId && propertyModal.apDraft) {
        if (!propertyModalValidation.ok) {
          notify(propertyModalValidation.message, 'warn');
          return;
        }
        updateApDraft(propertyModal.apId, propertyModal.apDraft);
        notify(
          propertyModalApDirty
            ? `${propertyModal.apId} AP 변경 사항을 미리보기에 반영했습니다. 상단 'AP 저장'으로 적용하세요.`
            : `${propertyModal.apId} AP 변경 사항이 원래대로 복원되었습니다.`,
          propertyModalApDirty ? 'info' : 'ok'
        );
      }
      setPropertyModal(null);
      return;
    }

    if (!canEditLimited) {
      setPropertyModal(null);
      return;
    }
    if (!propertyModalValidation.ok) {
      notify(propertyModalValidation.message, 'warn');
      return;
    }
    const trimmed = canFullEdit
      ? {
          firstName: propertyModal.firstName.trim(),
          lastName: propertyModal.lastName.trim(),
          employeeId: propertyModal.employeeId.trim(),
          userName: propertyModal.userName.trim(),
          agentLogin: propertyModal.isAgent ? propertyModal.agentLogin.trim() : '',
        }
      : {
          firstName: propertyModal.firstName.trim(),
          lastName: propertyModal.origLastName,
          employeeId: propertyModal.originalEmployeeId,
          userName: propertyModal.userName.trim(),
          agentLogin: propertyModal.origAgentLogin,
        };
    const rowBefore = existingList.find((r) => r._rowKey === propertyModal.rowKey);
    const nextDirty =
      trimmed.firstName !== propertyModal.origFirstName ||
      trimmed.lastName !== propertyModal.origLastName ||
      trimmed.employeeId !== propertyModal.originalEmployeeId ||
      trimmed.userName !== propertyModal.originalUserName ||
      trimmed.agentLogin !== propertyModal.origAgentLogin;
    const changedFromCurrentRow =
      !rowBefore ||
      rowBefore.firstName !== trimmed.firstName ||
      rowBefore.lastName !== trimmed.lastName ||
      rowBefore.employeeId !== trimmed.employeeId ||
      rowBefore.userName !== trimmed.userName ||
      rowBefore.agentLogin !== trimmed.agentLogin;

    updateExistingRow(propertyModal.rowKey, trimmed);
    if (canEditStructural && propertyModal.apId && propertyModal.apDraft) {
      updateApDraft(propertyModal.apId, propertyModal.apDraft);
    }
    setPropertyModal(null);

    if (changedFromCurrentRow || propertyModalApDirty) {
      notify(
        nextDirty || propertyModalApDirty
          ? `${trimmed.userName} 변경 사항을 미리보기에 반영했습니다. 상단 저장 버튼을 눌러 적용하세요.`
          : `${trimmed.userName} 변경 사항이 원래대로 복원되었습니다.`,
        nextDirty || propertyModalApDirty ? 'info' : 'ok'
      );
    }
  };

  const handleResetPropertyModal = () => {
    setPropertyModal((prev) =>
      prev
        ? {
            ...prev,
            firstName: prev.origFirstName,
            lastName: prev.origLastName,
            employeeId: prev.originalEmployeeId,
            userName: prev.originalUserName,
            agentLogin: prev.origAgentLogin,
            apDraft: prev.apOrig
              ? {
                  ...prev.apOrig,
                  agentSkill: [...prev.apOrig.agentSkill],
                  miniDashboardViewList: [...prev.apOrig.miniDashboardViewList],
                  callNumber: [...prev.apOrig.callNumber],
                  tenantCdList: [...prev.apOrig.tenantCdList],
                  brandCdList: [...prev.apOrig.brandCdList],
                }
              : prev.apDraft,
          }
        : null
    );
  };

  const handleViewFramePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!canEditStructural || e.button !== 0 || listBusy) return;
    const targetEl = e.target as HTMLElement;
    if (targetEl.closest('input, button, label, a')) return;
    const frameEl = viewFrameRef.current;
    if (!frameEl) return;

    const frameRect = frameEl.getBoundingClientRect();
    // Ignore pointerdown on vertical/horizontal scrollbar tracks
    if (e.clientX >= frameRect.left + frameEl.clientWidth || e.clientY >= frameRect.top + frameEl.clientHeight) {
      return;
    }

    const startedOnItem = Boolean(targetEl.closest('[data-person-rowkey]'));
    const toContentPos = (clientX: number, clientY: number) => ({
      x: Math.max(0, Math.min(frameEl.scrollWidth, clientX - frameRect.left + frameEl.scrollLeft)),
      y: Math.max(0, Math.min(frameEl.scrollHeight, clientY - frameRect.top + frameEl.scrollTop)),
    });

    const start = toContentPos(e.clientX, e.clientY);
    const additive = e.ctrlKey || e.metaKey || e.shiftKey;
    const baseSel = additive ? { ...selectedRowKeys } : {};
    let active = false;

    const onMove = (ev: PointerEvent) => {
      if (filteredUnifiedRows.length === 0) return;
      const cur = toContentPos(ev.clientX, ev.clientY);
      const dx = cur.x - start.x;
      const dy = cur.y - start.y;
      if (!active && Math.hypot(dx, dy) < 6) return;
      active = true;

      const box = {
        left: Math.min(start.x, cur.x),
        top: Math.min(start.y, cur.y),
        width: Math.abs(dx),
        height: Math.abs(dy),
      };
      setMarqueeRect(box);

      const boxRight = box.left + box.width;
      const boxBottom = box.top + box.height;
      const nextSel: Record<string, boolean> = { ...baseSel };

      const curFrameRect = frameEl.getBoundingClientRect();
      frameEl.querySelectorAll<HTMLElement>('[data-person-rowkey]').forEach((itemEl) => {
        const rowKey = itemEl.dataset.personRowkey;
        if (!rowKey) return;
        const ir = itemEl.getBoundingClientRect();
        const itemLeft = ir.left - curFrameRect.left + frameEl.scrollLeft;
        const itemTop = ir.top - curFrameRect.top + frameEl.scrollTop;
        const itemRight = itemLeft + ir.width;
        const itemBottom = itemTop + ir.height;
        const intersects = !(
          itemRight < box.left ||
          itemLeft > boxRight ||
          itemBottom < box.top ||
          itemTop > boxBottom
        );
        if (intersects) nextSel[rowKey] = true;
      });
      setSelectedRowKeys(nextSel);
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
      marqueeCleanupRef.current = null;
      setMarqueeRect(null);
    };

    const onPointerUp = () => {
      cleanup();
      if (active) {
        lastMarqueeEndedAtRef.current = performance.now();
      } else if (!startedOnItem && !additive) {
        // Simple click on empty canvas space always clears selection
        setSelectedRowKeys({});
      }
    };

    const onPointerCancel = () => {
      cleanup();
    };

    marqueeCleanupRef.current?.();
    marqueeCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
  };

  const handleConfirmDeleteExisting = async () => {
    if (
      !customerName ||
      (selectedExistingRows.length === 0 && selectedApOnlyIds.length === 0) ||
      deleteConfirmText.trim() !== '삭제한다'
    ) {
      return;
    }
    setDeleteModalOpen(false);
    setManageBusy(true);
    try {
      const apDeleteIds = Array.from(
        new Set([...selectedApOnlyIds, ...(deleteIncludeAp ? selectedLinkedApIds : [])])
      );
      let apDelOk = 0;
      let apDelFail = 0;
      if (apDeleteIds.length > 0 && apContext?.supported) {
        const apRes = await api.batchDeleteApAgents({
          customerName,
          agentIds: apDeleteIds,
          ctiTargets: [],
        });
        apDelOk = apRes.deletedCount;
        apDelFail = apRes.failedCount;
      }

      if (selectedExistingRows.length > 0) {
        // Step 1: Explicitly unlink Agent Logins from target Persons FIRST
        const withLogin = selectedExistingRows.filter(
          (p) => p.isAgent && Boolean(p._origAgentLogin.trim() || p.agentLogin.trim())
        );
        const unlinkFailedUsers = new Set<string>();
        let unlinkedCount = 0;

        if (withLogin.length > 0) {
          const unlinkPayload = withLogin.map((p) => ({
            originalUserName: p._origUserName,
            originalEmployeeId: p._origEmployeeId,
            userName: p._origUserName,
            firstName: p._origFirstName,
            lastName: p._origLastName,
            employeeId: p._origEmployeeId,
            isAgent: p.isAgent,
            agentLogin: '',
            updateGeneral: false,
            updateAgentLogin: true,
          }));
          const unlinkRes = await api.updatePersons(customerName, unlinkPayload);
          unlinkedCount = unlinkRes.updatedItems.length;
          unlinkRes.failed.forEach((f) => {
            if (f.originalUserName) unlinkFailedUsers.add(f.originalUserName.toLowerCase());
            if (f.userName) unlinkFailedUsers.add(f.userName.toLowerCase());
          });
          if (unlinkRes.failed.length > 0) {
            notify(`Agent Login 해제 실패 ${unlinkRes.failed.length}건으로 해당 Person 삭제를 중단했습니다.`, 'err');
          }
        }

        // Step 2: Delete Person objects whose Agent Login unlink succeeded
        const deleteTargets = selectedExistingRows.filter(
          (p) => !unlinkFailedUsers.has(p._origUserName.toLowerCase())
        );
        let personDeleted = 0;
        let personFailed = 0;
        if (deleteTargets.length > 0) {
          const payload = deleteTargets.map((p) => ({
            originalUserName: p._origUserName,
            originalEmployeeId: p._origEmployeeId,
            userName: p._origUserName,
            employeeId: p._origEmployeeId,
          }));
          const res = await api.deletePersons(customerName, payload);
          personDeleted = res.deletedItems.length;
          personFailed = res.failed.length;
        }
        notify(
          `삭제 완료 — Person ${personDeleted}명${unlinkedCount > 0 ? ` (Login 해제 ${unlinkedCount})` : ''}${
            apDeleteIds.length > 0 ? ` · AP ${apDelOk}명` : ''
          }${personFailed + apDelFail > 0 ? ` · 실패 ${personFailed + apDelFail}건` : ''}`,
          personFailed === 0 && unlinkFailedUsers.size === 0 && apDelFail === 0 ? 'ok' : 'warn'
        );
      } else {
        notify(
          `AP 계정 삭제 완료 (${apDelOk}명${apDelFail > 0 ? `, 실패 ${apDelFail}건` : ''})`,
          apDelFail === 0 ? 'ok' : 'warn'
        );
      }

      await Promise.all([loadPersons(customerName), loadApContext(customerName)]);
      onPersonsMutated?.();
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setManageBusy(false);
      setDeleteIncludeAp(false);
      setDeleteConfirmText('');
    }
  };

  // ==================== Registration Modal Helpers ====================
  const openCreateModal = () => {
    const initialCenter = customerName || (allowedCustomers.length === 1 ? allowedCustomers[0].name : '');
    setRegCustomerName(initialCenter);
    setRegCustSearch('');
    setChangingRegCenter(!initialCenter);
    setRegStep('preset');
    setPrefix('');
    setSeqSpec('');
    setLastName(initialCenter);
    setIsAgentRule(true);
    setManualNames('');
    setStaging([]);
    setDoGeneral(true);
    setDoAgentLogin(true);
    setCheckSummary(null);
    setCreateResult(null);
    setLoginPool([]);
    setPickedLogins([]);
    setCreateOpen(true);
  };

  const selectRegCenter = (cname: string) => {
    setRegCustomerName(cname);
    setLastName(cname);
    setChangingRegCenter(false);
    setRegStep('preset');
    setCheckSummary(null);
    setCreateResult(null);
    setLoginPool([]);
    setPickedLogins([]);
  };

  const presetValidation = useMemo(
    () => validatePresetInputs(prefix, seqSpec, lastName, manualNames),
    [prefix, seqSpec, lastName, manualNames]
  );

  const hasTypedAnyPreset = Boolean(prefix.trim() || seqSpec.trim());

  const runPreviewDuplicateCheck = async (targetCenter: string, rows: PersonBatchPayloadItem[]) => {
    if (!targetCenter || rows.length === 0) return;
    setPreviewCheckBusy(true);
    try {
      const res = await api.checkPersons(targetCenter, rows);
      setCheckSummary(res);
    } catch (e: any) {
      setCheckSummary(null);
      notify(`중복 검사 실패: ${e.message}`, 'err');
    } finally {
      setPreviewCheckBusy(false);
    }
  };

  const handleGoToPreview = async () => {
    if (!regCustomerName || !presetValidation.ok) return;
    const rows: PersonBatchPayloadItem[] = presetValidation.empIds.map((eid, idx) => ({
      employeeId: eid,
      userName: presetValidation.names[idx],
      firstName: presetValidation.names[idx],
      lastName: lastName.trim() || regCustomerName,
      isAgent: isAgentRule,
      agentLogin: '',
    }));
    setStaging(rows);
    setCreateResult(null);
    setCheckSummary(null);
    setRegStep('preview');
    await runPreviewDuplicateCheck(regCustomerName, rows);
  };

  // Validate staging rows cleanly inside Preview
  const previewDiagnostics = useMemo(() => {
    const rowErrors: Record<number, string[]> = {};
    const empCounts = new Map<string, number>();
    const userCounts = new Map<string, number>();

    staging.forEach((r) => {
      const ek = r.employeeId.trim().toLowerCase();
      const uk = r.userName.trim().toLowerCase();
      if (ek) empCounts.set(ek, (empCounts.get(ek) || 0) + 1);
      if (uk) userCounts.set(uk, (userCounts.get(uk) || 0) + 1);
    });

    const dupEmpServer = new Set((checkSummary?.dupEmpIds || []).map((x) => x.trim().toLowerCase()));
    const dupUserServer = new Set((checkSummary?.dupUserNames || []).map((x) => x.trim().toLowerCase()));

    let totalIssues = 0;
    staging.forEach((r, idx) => {
      const errs: string[] = [];
      const eid = r.employeeId.trim();
      const un = r.userName.trim();
      const fn = r.firstName.trim();
      const ln = r.lastName.trim();
      if (!eid) errs.push('Employee ID 누락');
      if (!un) errs.push('User Name 누락');
      if (!fn) errs.push('First Name 누락');
      if (!ln) errs.push('Last Name 누락');
      if (eid && (empCounts.get(eid.toLowerCase()) || 0) > 1) errs.push('목록 내 사번 중복');
      if (un && (userCounts.get(un.toLowerCase()) || 0) > 1) errs.push('목록 내 User Name 중복');
      if (doGeneral && eid && dupEmpServer.has(eid.toLowerCase())) errs.push('Config 사번 이미 존재');
      if (doGeneral && un && dupUserServer.has(un.toLowerCase())) errs.push('Config 이름 이미 존재');

      if (errs.length > 0) {
        rowErrors[idx] = errs;
        totalIssues += errs.length;
      }
    });

    const ok =
      staging.length > 0 &&
      totalIssues === 0 &&
      !previewCheckBusy &&
      (!doGeneral || checkSummary !== null) &&
      (doGeneral || doAgentLogin);

    return { ok, totalIssues, rowErrors };
  }, [staging, checkSummary, doGeneral, doAgentLogin, previewCheckBusy]);

  const agentRows = useMemo(() => staging.filter((r) => r.isAgent), [staging]);
  const assignedLoginCount = useMemo(
    () => agentRows.filter((r) => r.agentLogin.trim().length > 0).length,
    [agentRows]
  );

  // Open Agent Login Gallery Picker popup for Create Preview (distribute)
  const openLoginPickerPopup = async () => {
    if (!regCustomerName) return;
    setLoginPickerContext({ mode: 'distribute' });
    setFocusedTargetKey(null);
    setDraftRowLogins({});
    setLoginPoolBusy(true);
    setLoginPoolError('');
    setShowUsedInGallery(false);

    const currentAssigned = agentRows.map((r) => r.agentLogin.trim()).filter(Boolean);
    setPickedLogins(currentAssigned);

    try {
      const res = await api.fetchPersonLogins(regCustomerName);
      const items = res.items || [];
      setLoginPool(items);
      const availSet = new Set(items.filter((i) => i.isAvailable).map((i) => i.loginId));
      setPickedLogins((prev) => prev.filter((id) => availSet.has(id)));
    } catch (e: any) {
      setLoginPool([]);
      setLoginPoolError(e.message || '사용 가능한 Login ID 조회 실패');
    } finally {
      setLoginPoolBusy(false);
    }
  };

  // Open Agent Login Gallery Picker popup for Lookup Table single/multi-selected rows or CM Property modal
  const openLookupLoginPickerPopup = async (rows: EditablePersonRow[], applyToProperty = false) => {
    const validRows = rows.filter((r) => r.isAgent);
    if (!customerName || validRows.length === 0) {
      notify('Agent 계정이 포함된 행을 선택하세요.', 'warn');
      return;
    }

    const targets = validRows.map((row) => ({
      rowKey: row._rowKey,
      label: row.employeeId || row.userName,
      userName: row.userName,
      origLogins: row._origAgentLogin
        .split(/[\s,]+/)
        .map((s) => s.trim())
        .filter(Boolean),
    }));

    const initDraft: Record<string, string> = {};
    const initPicked: string[] = [];
    validRows.forEach((row) => {
      const v = row.agentLogin.trim();
      initDraft[row._rowKey] = v;
      if (v) initPicked.push(v);
    });

    setLoginPickerContext({
      mode: 'editRows',
      centerName: customerName,
      applyToProperty,
      targets,
    });
    setFocusedTargetKey(targets.length === 1 ? targets[0].rowKey : null);
    setDraftRowLogins(initDraft);
    setPickedLogins(initPicked);
    setLoginPoolBusy(true);
    setLoginPoolError('');
    setShowUsedInGallery(false);

    try {
      const res = await api.fetchPersonLogins(customerName);
      setLoginPool(res.items || []);
    } catch (e: any) {
      setLoginPool([]);
      setLoginPoolError(e.message || '사용 가능한 Login ID 조회 실패');
    } finally {
      setLoginPoolBusy(false);
    }
  };

  const editTargetsOrigSet = useMemo(() => {
    const set = new Set<string>();
    if (loginPickerContext?.mode === 'editRows') {
      loginPickerContext.targets.forEach((t) => t.origLogins.forEach((id) => set.add(id)));
    }
    return set;
  }, [loginPickerContext]);

  const locallyClaimedOutsideTargets = useMemo(() => {
    if (loginPickerContext?.mode !== 'editRows') return new Set<string>();
    const targetKeySet = new Set(loginPickerContext.targets.map((t) => t.rowKey));
    const set = new Set<string>();
    existingList.forEach((r) => {
      if (targetKeySet.has(r._rowKey)) return;
      r.agentLogin
        .split(/[\s,]+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .forEach((id) => set.add(id));
    });
    return set;
  }, [existingList, loginPickerContext]);

  // Used by another target chip in the same multi-edit popup when focused on one specific Person
  const draftOwnerByLogin = useMemo(() => {
    const map = new Map<string, string>();
    if (loginPickerContext?.mode !== 'editRows') return map;
    loginPickerContext.targets.forEach((t) => {
      const val = (draftRowLogins[t.rowKey] || '').trim();
      if (!val) return;
      val
        .split(/[\s,]+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .forEach((id) => map.set(id, t.label));
    });
    return map;
  }, [loginPickerContext, draftRowLogins]);

  const isTileSelectable = (item: PersonLoginPoolItem): boolean => {
    if (!loginPickerContext) return false;
    if (loginPickerContext.mode === 'editRows') {
      if (locallyClaimedOutsideTargets.has(item.loginId)) return false;
      if (focusedTargetKey) {
        const owner = draftOwnerByLogin.get(item.loginId);
        const focusedLabel = loginPickerContext.targets.find((t) => t.rowKey === focusedTargetKey)?.label;
        if (owner && owner !== focusedLabel) return false;
      }
      return item.isAvailable || editTargetsOrigSet.has(item.loginId);
    }
    return item.isAvailable;
  };

  const availablePoolItems = useMemo(
    () => loginPool.filter((i) => isTileSelectable(i)),
    [loginPool, loginPickerContext, focusedTargetKey, draftOwnerByLogin, locallyClaimedOutsideTargets, editTargetsOrigSet]
  );

  const visibleGalleryLogins = useMemo(
    () => (showUsedInGallery ? loginPool : availablePoolItems),
    [loginPool, availablePoolItems, showUsedInGallery]
  );

  const syncBatchDraftFromOrder = (orderedLogins: string[]) => {
    if (loginPickerContext?.mode !== 'editRows') return;
    const nextDraft: Record<string, string> = {};
    loginPickerContext.targets.forEach((t, idx) => {
      nextDraft[t.rowKey] = idx < orderedLogins.length ? orderedLogins[idx] : '';
    });
    setDraftRowLogins(nextDraft);
  };

  const switchEditFocus = (nextKey: string | null) => {
    if (loginPickerContext?.mode !== 'editRows') return;
    setFocusedTargetKey(nextKey);
    if (nextKey === null) {
      // Rebuild ordered picks across all targets from current draft assignments
      const ordered = loginPickerContext.targets
        .map((t) => (draftRowLogins[t.rowKey] || '').trim())
        .filter(Boolean);
      setPickedLogins(ordered);
    }
  };

  const applyGalleryTileAction = (loginId: string, action: 'select' | 'deselect') => {
    if (!loginPickerContext) return;
    if (loginPickerContext.mode === 'editRows') {
      if (focusedTargetKey) {
        setDraftRowLogins((prev) => ({
          ...prev,
          [focusedTargetKey]: action === 'select' ? loginId : '',
        }));
        return;
      }
      // Batch edit ('전체 일괄'): preserve existing slot assignments, assign new into first empty slot
      setDraftRowLogins((prev) => {
        const next = { ...prev };
        const holder = loginPickerContext.targets.find((t) => (next[t.rowKey] || '').trim() === loginId);
        if (action === 'deselect') {
          if (holder) next[holder.rowKey] = '';
          return next;
        }
        if (holder) return next;
        const emptyTarget = loginPickerContext.targets.find((t) => !(next[t.rowKey] || '').trim());
        if (emptyTarget) next[emptyTarget.rowKey] = loginId;
        return next;
      });
      return;
    }

    setPickedLogins((prev) => {
      if (action === 'deselect') {
        return prev.filter((x) => x !== loginId);
      }
      if (prev.includes(loginId) || prev.length >= agentRows.length) return prev;
      return [...prev, loginId];
    });
  };

  const handleGalleryPointerDown = (e: React.PointerEvent, item: PersonLoginPoolItem) => {
    if (e.button !== 0 || !isTileSelectable(item) || !loginPickerContext) return;
    e.preventDefault();

    if (loginPickerContext.mode === 'editRows' && focusedTargetKey) {
      galleryDragRef.current = null;
      const curVal = (draftRowLogins[focusedTargetKey] || '').trim();
      setDraftRowLogins((prev) => ({
        ...prev,
        [focusedTargetKey]: curVal === item.loginId ? '' : item.loginId,
      }));
      return;
    }

    if (loginPickerContext.mode === 'editRows') {
      const assignedCount = loginPickerContext.targets.filter((t) => (draftRowLogins[t.rowKey] || '').trim()).length;
      const isPicked = loginPickerContext.targets.some((t) => (draftRowLogins[t.rowKey] || '').trim() === item.loginId);
      const action: 'select' | 'deselect' = isPicked ? 'deselect' : 'select';
      if (action === 'select' && assignedCount >= loginPickerContext.targets.length) {
        notify(`대상 인원(${loginPickerContext.targets.length}명)만큼 이미 배정되었습니다.`, 'warn');
        return;
      }
      galleryDragRef.current = action;
      applyGalleryTileAction(item.loginId, action);
      return;
    }

    const isPicked = pickedLogins.includes(item.loginId);
    const action: 'select' | 'deselect' = isPicked ? 'deselect' : 'select';
    if (action === 'select' && pickedLogins.length >= agentRows.length) {
      notify(`대상 인원(${agentRows.length}명)만큼 이미 선택되었습니다.`, 'warn');
      return;
    }
    galleryDragRef.current = action;
    applyGalleryTileAction(item.loginId, action);
  };

  const handleGalleryPointerEnter = (item: PersonLoginPoolItem) => {
    if (!galleryDragRef.current || !isTileSelectable(item)) return;
    applyGalleryTileAction(item.loginId, galleryDragRef.current);
  };

  const handleGalleryAutoDistribute = () => {
    if (!loginPickerContext) return;
    if (availablePoolItems.length === 0) {
      notify('사용 가능한 Agent Login ID가 없습니다.', 'warn');
      return;
    }
    if (loginPickerContext.mode === 'editRows' && focusedTargetKey) {
      const firstId = availablePoolItems[0].loginId;
      setDraftRowLogins((prev) => ({ ...prev, [focusedTargetKey]: firstId }));
      notify(`'${firstId}' 선택 완료`, 'ok');
      return;
    }
    const targetCount =
      loginPickerContext.mode === 'editRows' ? loginPickerContext.targets.length : agentRows.length;
    const picked = availablePoolItems.slice(0, targetCount).map((i) => i.loginId);
    setPickedLogins(picked);
    if (loginPickerContext.mode === 'editRows') {
      syncBatchDraftFromOrder(picked);
    }
    notify(`${picked.length}개 Login ID 자동 분배 선택 완료`, 'ok');
  };

  const handleClearOrDeleteTargetLogins = () => {
    if (!loginPickerContext) return;
    if (loginPickerContext.mode === 'editRows') {
      if (focusedTargetKey) {
        setDraftRowLogins((prev) => ({ ...prev, [focusedTargetKey]: '' }));
        notify('선택된 Person의 Agent Login 해제 대기 상태입니다.', 'info');
      } else {
        const cleared: Record<string, string> = {};
        loginPickerContext.targets.forEach((t) => {
          cleared[t.rowKey] = '';
        });
        setDraftRowLogins(cleared);
        setPickedLogins([]);
        notify(`선택된 ${loginPickerContext.targets.length}명의 Agent Login 전체 해제 대기 상태입니다.`, 'info');
      }
      return;
    }
    setPickedLogins([]);
  };

  const handleApplyLoginDistribution = () => {
    if (!loginPickerContext) return;
    if (loginPickerContext.mode === 'editRows') {
      if (loginPickerContext.applyToProperty) {
        const target = loginPickerContext.targets[0];
        if (target) {
          const picked = (draftRowLogins[target.rowKey] || '').trim();
          setPropertyModal((prev) => (prev ? { ...prev, agentLogin: picked } : null));
        }
        setLoginPickerContext(null);
        return;
      }

      const nextList = existingList.map((row) =>
        Object.prototype.hasOwnProperty.call(draftRowLogins, row._rowKey)
          ? { ...row, agentLogin: draftRowLogins[row._rowKey] }
          : row
      );
      setExistingList(nextList);

      setSelectedRowKeys((prev) => {
        const nextSel = { ...prev };
        nextList.forEach((r) => {
          if (Object.prototype.hasOwnProperty.call(draftRowLogins, r._rowKey)) {
            if (isExistingRowDirty(r)) nextSel[r._rowKey] = true;
          }
        });
        return nextSel;
      });

      const changedCount = nextList.filter(
        (r) =>
          Object.prototype.hasOwnProperty.call(draftRowLogins, r._rowKey) &&
          r.agentLogin !== r._origAgentLogin
      ).length;

      setLoginPickerContext(null);
      notify(
        changedCount > 0
          ? `Agent Login ${changedCount}명 변경 미리보기 반영 (상단 '변경사항 저장' 클릭 시 적용)`
          : '변경된 Agent Login이 없습니다.',
        changedCount > 0 ? 'ok' : 'info'
      );
      return;
    }

    let cursor = 0;
    setStaging((prev) =>
      prev.map((row) => {
        if (!row.isAgent) return { ...row, agentLogin: '' };
        const assigned = cursor < pickedLogins.length ? pickedLogins[cursor] : '';
        cursor++;
        return { ...row, agentLogin: assigned };
      })
    );
    setLoginPickerContext(null);
    notify(
      pickedLogins.length > 0
        ? `Agent Login ${pickedLogins.length}건 미리보기 분배 적용 완료`
        : 'Agent Login 배정이 초기화되었습니다.',
      'ok'
    );
  };

  const swapStagingLogins = (fromIdx: number | null, toIdx: number) => {
    if (fromIdx === null || fromIdx === toIdx) return;
    if (!staging[fromIdx]?.isAgent || !staging[toIdx]?.isAgent) return;
    setStaging((prev) => {
      const next = [...prev];
      const a = next[fromIdx];
      const b = next[toIdx];
      if (!a || !b) return prev;
      next[fromIdx] = { ...a, agentLogin: b.agentLogin };
      next[toIdx] = { ...b, agentLogin: a.agentLogin };
      return next;
    });
    notify(`Agent Login 교체: ${staging[fromIdx].employeeId} ↔ ${staging[toIdx].employeeId}`, 'ok');
  };

  const handleExecuteCreate = async () => {
    if (!regCustomerName || !previewDiagnostics.ok) return;
    setCreateBusy(true);
    try {
      const res = await api.createPersons(regCustomerName, doGeneral, doAgentLogin, staging);
      setCreateResult(res);
      if (res.failed.length === 0) {
        notify(`Person 생성 완료 (${res.createdItems.length}건)`, 'ok');
      } else {
        notify(
          `생성 ${res.createdItems.length}건 · 스킵 ${res.skipped.length}건 · 실패 ${res.failed.length}건`,
          'warn'
        );
      }
      if (regCustomerName === customerName) {
        await loadPersons(regCustomerName);
        onPersonsMutated?.();
      }
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setCreateBusy(false);
    }
  };

  const handleFinishCreateModal = () => {
    const createdCenter = regCustomerName;
    setCreateOpen(false);
    if (createdCenter) {
      if (embedded && onCenterChange) {
        onCenterChange(createdCenter);
      } else {
        setCustomerName(createdCenter);
      }
      loadPersons(createdCenter);
      onPersonsMutated?.();
    }
  };

  // Manual Name sub-popup derived preview
  const namePopupList = useMemo(() => parseManualNameList(nameDraft), [nameDraft]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      {/* Top Sub-Header: Standalone mode only (embedded mode uses unified header) */}
      {!embedded && (
        <div className="sub-header person-sub-header">
          <div className="block-title-group" style={{ minWidth: 0 }}>
            <span className="block-title">상담사 관리</span>

            {selectedCustomer && (
              <>
                <span className="person-center-pill">
                  <Building2 size={13} style={{ color: 'var(--primary)' }} />
                  <span>
                    {selectedCustomer.name}
                    {selectedCustomer.floor ? ` (${selectedCustomer.floor})` : ''}
                  </span>
                </span>
                {allowedCustomers.length > 1 && (
                  <button
                    type="button"
                    className="prov-center-back-btn"
                    disabled={listBusy || manageBusy}
                    onClick={() => setCustomerName('')}
                    title="센터 선택 화면으로 돌아가기"
                  >
                    <ArrowLeft size={13} /> 센터 선택으로
                  </button>
                )}
              </>
            )}
          </div>

          <div className="person-sub-header-center">
            {selectedCustomer && canEditStructural && (
              <button type="button" className="person-register-cta" onClick={openCreateModal}>
                <UserPlus size={15} strokeWidth={2.3} />
                <span>신규생성</span>
                <Sparkles size={13} />
              </button>
            )}
          </div>

          <div className="person-sub-header-right">
            {selectedCustomer && !canFullEdit && (
              hasTempGrant ? (
                <span className="pill ok" style={{ fontSize: 11.5, gap: 5 }}>
                  <Clock size={12} />
                  임시 수정 가능 ({formatCountdown(tempRemainingSec)})
                </span>
              ) : (
                <span className="pill neutral" style={{ fontSize: 11.5, gap: 5 }}>
                  <Lock size={12} />
                  확인 전용 (First / User Name 요청 가능)
                </span>
              )
            )}
          </div>
        </div>
      )}

      {/* Main Content Area = Person 조회 */}
      <div
        style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: 14 }}
        onClick={(e) => {
          if (e.target === e.currentTarget && selectedCustomer) setSelectedRowKeys({});
        }}
      >
        {!selectedCustomer ? (
          allowedCustomers.length === 0 ? (
            <div className="center-hero-wrap">
              <div className="card" style={{ padding: 28, textAlign: 'center', maxWidth: 460 }}>
                <Lock size={26} style={{ color: 'var(--warn)', marginBottom: 8 }} />
                <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 6 }}>배정된 소속 센터가 없습니다</div>
                <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                  관리자(ADMIN)에게 계정 · 권한 관리에서 소속 센터 지정을 요청해 주세요.
                </div>
              </div>
            </div>
          ) : (
            <CenterSpotlightPicker customers={allowedCustomers} onSelect={setCustomerName} />
          )
        ) : loadedCustomer !== selectedCustomer.name ? (
          <div key={`loading-${selectedCustomer.name}`} className="tab-panel-enter" style={{ paddingTop: 48 }}>
            <div className="prov-busy-card">
              <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                <Loader2 size={17} className="spin" style={{ color: 'var(--primary)' }} />
                <span style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text)' }}>
                  &apos;{selectedCustomer.name}&apos; 상담사 목록 조회 중...
                </span>
              </div>
              <div className="prov-busy-progress-track">
                <div className="prov-busy-progress-bar" />
              </div>
            </div>
          </div>
        ) : (
          <div
            key={`loaded-${selectedCustomer.name}`}
            className="tab-panel-enter"
            style={{ display: 'flex', flexDirection: 'column', gap: 10, height: '100%' }}
            onClick={(e) => {
              if (e.target === e.currentTarget) setSelectedRowKeys({});
            }}
          >
            {/* Search & Inline Action Bar */}
            <div
              className="card"
              style={{
                padding: '9px 12px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 8,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className={`btn sm person-detail-btn${detailOpen || hasActiveDetail ? ' is-active' : ''}`}
                  onClick={() => setDetailOpen((v) => !v)}
                  aria-expanded={detailOpen}
                  title="검색 및 정렬 옵션 열기/접기"
                >
                  <SlidersHorizontal size={12} />
                  <span>상세</span>
                  {hasActiveDetail && <span className="person-detail-dot" />}
                  {detailOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                </button>
                <button
                  type="button"
                  className="btn sm"
                  disabled={listBusy || manageBusy || apSaveBusy || apLoading}
                  onClick={() => {
                    loadPersons(customerName);
                    if (canViewAp) loadApContext(customerName);
                    if (!canFullEdit) loadTempStatus(customerName);
                  }}
                >
                  <RefreshCw size={12} className={listBusy || apLoading ? 'spin' : ''} /> 새로고침
                </button>
                <SegmentedTabs
                  value={viewMode}
                  onChange={setViewMode}
                  ariaLabel="Person 보기 방식"
                  items={[
                    {
                      value: 'icon',
                      label: (
                        <>
                          <LayoutGrid size={13} /> 아이콘
                        </>
                      ),
                    },
                    {
                      value: 'card',
                      label: (
                        <>
                          <CreditCard size={13} /> 프로필 카드
                        </>
                      ),
                    },
                    {
                      value: 'excel',
                      label: (
                        <>
                          <Table2 size={13} /> 엑셀
                        </>
                      ),
                    },
                  ]}
                />
                <span className="pill neutral">
                  {filteredUnifiedRows.length === unifiedRows.length
                    ? `총 ${unifiedRows.length}명`
                    : `${filteredUnifiedRows.length} / ${unifiedRows.length}명`}
                </span>
                {!canViewAp ? null : apLoading ? (
                  <span className="pill neutral" style={{ fontSize: 11 }}>
                    <Loader2 size={11} className="spin" /> AP 조회중
                  </span>
                ) : apContext?.supported && apContext.ok ? (
                  <span
                    className="pill ap-pill"
                    style={{ fontSize: 11 }}
                    title={`${apContext.apiBase} · 계정 ${apContext.authUsername}`}
                  >
                    <Shield size={11} /> AP {hideApOnlyForManager ? scopeCounts.linked : Object.keys(apOriginals).length}명
                  </span>
                ) : apContext && !apContext.supported ? (
                  <span className="pill neutral" style={{ fontSize: 11, opacity: 0.78 }} title={apContext.skipReason}>
                    AP 미지원
                  </span>
                ) : apError ? (
                  <span className="pill warn" style={{ fontSize: 11 }} title={apError}>
                    AP 오류
                  </span>
                ) : null}
                {canViewAp && apContext?.supported && apContext.ok && (scopeCounts.linked > 0 || (!hideApOnlyForManager && scopeCounts.apOnly > 0)) && (
                  <div className="ap-scope-chips">
                    {(
                      [
                        ['all', `전체 ${scopeCounts.all}`],
                        ['linked', `연동 ${scopeCounts.linked}`],
                        ['person_only', `Person만 ${scopeCounts.personOnly}`],
                        ...(!hideApOnlyForManager ? ([['ap_only', `AP전용 ${scopeCounts.apOnly}`]] as [ApScopeFilter, string][]) : []),
                      ] as [ApScopeFilter, string][]
                    ).map(([k, lbl]) => (
                      <button
                        key={k}
                        type="button"
                        className={`ap-scope-chip${apScopeFilter === k ? ' is-active' : ''}${k === 'ap_only' ? ' is-ap' : ''}`}
                        onClick={() => setApScopeFilter(k)}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                )}
                {viewMode !== 'excel' && canEditStructural && unifiedRows.length > 0 && (
                  <label className="person-select-all-toggle">
                    <input
                      type="checkbox"
                      checked={
                        filteredUnifiedRows.length > 0 &&
                        filteredUnifiedRows.every((r) => Boolean(selectedRowKeys[r.rowKey]))
                      }
                      onChange={(e) => {
                        const checked = e.target.checked;
                        const next = { ...selectedRowKeys };
                        filteredUnifiedRows.forEach((r) => {
                          if (checked) next[r.rowKey] = true;
                          else delete next[r.rowKey];
                        });
                        setSelectedRowKeys(next);
                      }}
                    />
                    <span>전체 선택</span>
                  </label>
                )}
                {dirtyCount > 0 && canEditLimited && (
                  <span className="pill warn">Person 변경 {dirtyCount}명</span>
                )}
                {apDirtyCount > 0 && canEditStructural && (
                  <span className="pill ap-dirty-pill">AP 변경 {apDirtyCount}명</span>
                )}
              </div>

              {((dirtyCount > 0 && canEditLimited) ||
                (apDirtyCount > 0 && canEditStructural) ||
                (selectedUnifiedRows.length > 0 && canEditStructural)) && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  {dirtyCount > 0 && canEditLimited && (
                    <>
                      <button
                        type="button"
                        className="btn sm primary"
                        disabled={manageBusy || apSaveBusy}
                        onClick={handleUpdateExisting}
                      >
                        {manageBusy ? <Loader2 size={12} className="spin" /> : <Save size={12} />}
                        Person 저장 ({dirtyCount}명)
                      </button>
                      <button
                        type="button"
                        className="btn sm"
                        disabled={manageBusy}
                        onClick={handleDiscardDirtyChanges}
                        title="Person 미저장 변경 사항을 원래대로 되돌리기"
                      >
                        <RotateCcw size={12} /> Person 취소
                      </button>
                    </>
                  )}
                  {apDirtyCount > 0 && canEditStructural && (
                    <>
                      <button
                        type="button"
                        className="btn sm ap-save-btn"
                        disabled={apSaveBusy || manageBusy}
                        onClick={handleSaveApChanges}
                      >
                        {apSaveBusy ? <Loader2 size={12} className="spin" /> : <Save size={12} />}
                        AP 저장 ({apDirtyCount}명)
                      </button>
                      <button
                        type="button"
                        className="btn sm"
                        disabled={apSaveBusy}
                        onClick={handleDiscardApChanges}
                        title="AP 미저장 변경 사항을 원래대로 되돌리기"
                      >
                        <RotateCcw size={12} /> AP 취소
                      </button>
                    </>
                  )}
                  {canEditStructural && selectedUnifiedRows.length > 0 && (
                    <>
                      <span className="pill ok">{selectedUnifiedRows.length}명 선택</span>
                      {selectedExistingAgentRows.length > 0 && (
                        <button
                          type="button"
                          className="btn sm oxe"
                          disabled={manageBusy}
                          onClick={() => openLookupLoginPickerPopup(selectedExistingAgentRows)}
                        >
                          <Grid size={12} /> Agent Login ({selectedExistingAgentRows.length})
                        </button>
                      )}
                      {selectedApIds.length > 0 && apContext?.supported && (
                        <button
                          type="button"
                          className="btn sm ap-btn"
                          disabled={apSaveBusy || manageBusy}
                          onClick={() => setApBatchModalOpen(true)}
                          title="선택된 AP 계정의 센터 · 팀 · 등급 일괄 변경"
                        >
                          <SlidersHorizontal size={12} /> AP 일괄 설정 ({selectedApIds.length})
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn sm danger"
                        disabled={manageBusy || apSaveBusy}
                        onClick={() => {
                          setDeleteIncludeAp(false);
                          setDeleteConfirmText('');
                          setDeleteModalOpen(true);
                        }}
                      >
                        <Trash2 size={12} /> 선택 삭제
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>

            {!canFullEdit && (
              <div className={`person-temp-banner ${hasTempGrant ? 'is-active' : tempStatus?.pendingRequest ? 'is-pending' : 'is-readonly'}`}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', minWidth: 0 }}>
                  {hasTempGrant && tempStatus?.activeGrant ? (
                    <>
                      <span className="pill ok" style={{ gap: 5, fontWeight: 700 }}>
                        <KeyRound size={12} /> 임시 수정 권한 활성
                      </span>
                      <span className="mono person-temp-countdown">
                        <Clock size={12} /> 남은 시간 {formatCountdown(tempRemainingSec)}
                      </span>
                      <span style={{ fontSize: 12, color: 'var(--text)' }}>
                        허용 범위: <strong>First Name</strong> · <strong>User Name</strong>
                        {tempStatus.activeGrant.reviewedBy ? ` (승인: ${tempStatus.activeGrant.reviewedBy})` : ''}
                      </span>
                    </>
                  ) : tempStatus?.pendingRequest ? (
                    <>
                      <span className="pill warn" style={{ gap: 5, fontWeight: 700 }}>
                        <Clock size={12} /> 임시 수정 권한 승인 대기 중
                      </span>
                      <span style={{ fontSize: 12, color: 'var(--text)' }}>
                        요청 시간: {formatPresetDuration(tempStatus.pendingRequest.requestedMinutes)} · 사유: {tempStatus.pendingRequest.reason}
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="pill neutral" style={{ gap: 5, fontWeight: 700 }}>
                        <Lock size={12} /> 확인 전용 (수정 불가)
                      </span>
                      <span style={{ fontSize: 12, color: 'var(--muted)' }}>
                        Person의 <strong>First Name</strong> · <strong>User Name</strong> 수정이 필요하면 관리자에게 임시 권한을 요청하세요.
                      </span>
                      {tempStatus?.recentRequests?.[0]?.status === 'REJECTED' && (
                        <span className="pill err" style={{ fontSize: 11 }}>
                          최근 요청 반려{tempStatus.recentRequests[0].reviewNote ? `: ${tempStatus.recentRequests[0].reviewNote}` : ''}
                        </span>
                      )}
                    </>
                  )}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                  {hasTempGrant ? (
                    <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                      만료 예정: {tempStatus?.activeGrant?.expiresAt}
                    </span>
                  ) : tempStatus?.pendingRequest ? (
                    <>
                      <button
                        type="button"
                        className="btn xs"
                        disabled={tempReqBusy}
                        onClick={() => loadTempStatus(customerName)}
                      >
                        <RefreshCw size={11} /> 상태 확인
                      </button>
                      <button
                        type="button"
                        className="btn xs danger"
                        disabled={tempReqBusy}
                        onClick={handleCancelPendingTempRequest}
                      >
                        요청 취소
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="btn sm oxe"
                      onClick={() => {
                        setTempReqReason('');
                        setTempReqModalOpen(true);
                      }}
                    >
                      <KeyRound size={13} /> 수정 임시 권한 요청
                    </button>
                  )}
                </div>
              </div>
            )}

            {dirtyCount > 0 && !canEditLimited && (
              <div className="prov-error-banner">
                <strong>임시 권한 만료:</strong> 미저장 변경 {dirtyCount}건이 있으나 현재 활성화된 수정 권한이 없습니다.{' '}
                <button type="button" className="btn xs" onClick={handleDiscardDirtyChanges}>
                  변경 초기화
                </button>
              </div>
            )}

            {listError && (
              <div className="prov-error-banner">
                <strong>조회 오류:</strong> {listError}
              </div>
            )}

            {detailOpen && (
              <div className="person-detail-drawer tab-panel-enter">
                <div className="person-detail-search-row">
                  <div className="person-detail-search-box">
                    <Search size={13} className="person-detail-search-icon" />
                    <input
                      className="input sm"
                      style={{ width: '100%', paddingLeft: 28, paddingRight: manageFilter ? 28 : 10 }}
                      value={manageFilter}
                      onChange={(e) => setManageFilter(e.target.value)}
                      placeholder="Employee ID / 이름 / Login 검색..."
                    />
                    {manageFilter && (
                      <button
                        type="button"
                        className="person-detail-clear"
                        onClick={() => setManageFilter('')}
                        title="검색어 지우기"
                      >
                        <X size={12} />
                      </button>
                    )}
                  </div>

                  {hasActiveDetail && (
                    <button
                      type="button"
                      className="btn xs"
                      onClick={() => {
                        setManageFilter('');
                        setApScopeFilter('all');
                        setSortKey(null);
                        setSortDir('asc');
                      }}
                      title="검색어 및 정렬 기준 초기화"
                    >
                      <RotateCcw size={11} /> 초기화
                    </button>
                  )}
                </div>

                <div className="person-sort-bar is-inside-detail">
                  <span className="person-sort-label">정렬:</span>
                  {(
                    [
                      ['employeeId', 'Employee ID'],
                      ['userName', 'User Name'],
                      ['firstName', 'First Name'],
                      ['lastName', 'Last Name'],
                      ['isAgent', 'Agent'],
                      ['agentLogin', 'Agent Login'],
                      ...(canUnusedRead ? ([['idleDays', '미사용 일수']] as [PersonSortKey, string][]) : []),
                    ] as [PersonSortKey, string][]
                  ).map(([key, label]) => {
                    const active = sortKey === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        className={`person-sort-pill${active ? ' is-active' : ''}`}
                        onClick={() => handleToggleSort(key)}
                      >
                        <span>{label}</span>
                        {active ? (
                          sortDir === 'asc' ? (
                            <ArrowUp size={11} />
                          ) : (
                            <ArrowDown size={11} />
                          )
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Existing Persons Views: Excel / Icon / Profile Card */}
            {viewMode !== 'excel' ? (
              <>
                <div
                  ref={viewFrameRef}
                  className={`person-view-frame is-fit${marqueeRect ? ' is-marquee-dragging' : ''}`}
                  onPointerDown={handleViewFramePointerDown}
                >
                  <div className="person-view-inner">
                    {marqueeRect && <div className="person-marquee-box" style={marqueeRect} />}
                    {listBusy ? (
                      <div style={{ textAlign: 'center', padding: 48, color: 'var(--muted)', fontSize: 13 }}>
                        <Loader2 size={16} className="spin" style={{ verticalAlign: 'middle', marginRight: 6 }} />
                        Person 목록 조회 중...
                      </div>
                    ) : filteredUnifiedRows.length === 0 ? (
                      <div style={{ textAlign: 'center', padding: 48, color: 'var(--muted)', fontSize: 13 }}>
                        조회된 계정이 없습니다.
                      </div>
                    ) : viewMode === 'icon' ? (
                      <div key="icon" className="person-icon-grid tab-panel-enter">
                        {filteredUnifiedRows.map((row) => {
                          const isSelected = Boolean(selectedRowKeys[row.rowKey]);
                          const apDirty = Boolean(row.apDraft && row.apOrig && isApDraftDirty(row.apDraft, row.apOrig));
                          if (row.kind === 'ap_only' && row.apDraft) {
                            const d = row.apDraft;
                            const orgLbl = formatApOrgLabel(apContext?.orgs || [], d.orgId, d.agentPg);
                            const roleLbl = formatApRoleLabel(apContext?.roles || [], d.roleId, d.role);
                            return (
                              <div
                                key={row.rowKey}
                                data-person-rowkey={row.rowKey}
                                role="button"
                                tabIndex={0}
                                className={`person-icon-tile is-ap-only${isSelected ? ' is-selected' : ''}${apDirty ? ' is-ap-dirty' : ''}`}
                                onClick={() => {
                                  if (performance.now() - lastMarqueeEndedAtRef.current < 160) return;
                                  openPropertyModal(row);
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    openPropertyModal(row);
                                  }
                                }}
                                title="AP 전용 계정 · 클릭하여 상세 조회/수정"
                              >
                                {canEditStructural && (
                                  <label
                                    className="person-tile-check"
                                    onPointerDown={(e) => e.stopPropagation()}
                                    onClick={(e) => e.stopPropagation()}
                                    title="다중 선택"
                                  >
                                    <input
                                      type="checkbox"
                                      checked={isSelected}
                                      onChange={(e) => setRowChecked(row.rowKey, e.target.checked)}
                                    />
                                  </label>
                                )}
                                <span className={`person-tile-ap-tag${apDirty ? ' is-dirty' : ''}`}>
                                  {apDirty ? 'AP변경' : 'AP전용'}
                                </span>

                                <div className="person-cm-avatar is-lg is-ap-only">
                                  <Shield size={22} />
                                </div>

                                <div className="person-icon-title mono" title={d.agentId}>
                                  {d.agentId}
                                </div>
                                <div className="person-icon-sub" title={`${d.agentNm || '-'} · ${orgLbl}`}>
                                  {d.agentNm || '-'} · {roleLbl}
                                </div>

                                <span className={`person-login-badge is-ap-badge ${d.agentCtiId ? 'has-login' : 'is-empty'}`}>
                                  <Monitor size={10} />
                                  {d.agentCtiId ? `CTI ${d.agentCtiId}` : `DN ${d.agentDN || '미지정'}`}
                                </span>
                                {(() => {
                                  const idle = resolveRowIdle(row);
                                  return idle && idle.idleDays > 0 ? (
                                    <div style={{ marginTop: 4 }}>
                                      <UnusedIdleBadge item={idle} compact />
                                    </div>
                                  ) : null;
                                })()}
                              </div>
                            );
                          }

                          const p = row.person!;
                          const dirty = isExistingRowDirty(p);
                          const userDirty = p.userName !== p._origUserName;
                          const firstDirty = p.firstName !== p._origFirstName;
                          const empDirty = p.employeeId !== p._origEmployeeId;
                          const loginDirty = p.agentLogin !== p._origAgentLogin;
                          return (
                            <div
                              key={row.rowKey}
                              data-person-rowkey={row.rowKey}
                              role="button"
                              tabIndex={0}
                              className={`person-icon-tile${isSelected ? ' is-selected' : ''}${dirty ? ' is-dirty' : ''}${apDirty ? ' is-ap-dirty' : ''}`}
                              onClick={() => {
                                if (performance.now() - lastMarqueeEndedAtRef.current < 160) return;
                                openPropertyModal(row);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  openPropertyModal(row);
                                }
                              }}
                              title={
                                canEditStructural
                                  ? '클릭: 상세/AP 편집 · 드래그: 다중 선택'
                                  : canEditLimited
                                    ? '클릭: First · User Name 수정'
                                    : '클릭: 상세 정보 확인'
                              }
                            >
                              {canEditStructural && (
                                <label
                                  className="person-tile-check"
                                  onPointerDown={(e) => e.stopPropagation()}
                                  onClick={(e) => e.stopPropagation()}
                                  title="다중 선택"
                                >
                                  <input
                                    type="checkbox"
                                    checked={isSelected}
                                    onChange={(e) => setRowChecked(row.rowKey, e.target.checked)}
                                  />
                                </label>
                              )}
                              {dirty || apDirty ? (
                                <span className="person-tile-dirty-pill" title="미저장 변경 사항 있음">
                                  {dirty && apDirty ? 'P+AP변경' : apDirty ? 'AP변경' : '변경'}
                                </span>
                              ) : row.apId ? (
                                <span className="person-tile-ap-linked-pill" title={`AP 계정 연동 (${row.apId})`}>
                                  AP
                                </span>
                              ) : null}

                              <div className={`person-cm-avatar is-lg ${p.isAgent ? 'is-agent' : 'is-general'}`}>
                                {p.isAgent ? <Headphones size={22} /> : <User size={22} />}
                              </div>

                              <div
                                className={`person-icon-title${userDirty ? ' is-dirty-field' : ''}`}
                                title={userDirty ? `변경 전: ${p._origUserName || '-'}` : p.userName || p.employeeId}
                              >
                                {p.userName || p.employeeId}
                              </div>
                              <div
                                className={`person-icon-sub${firstDirty || empDirty ? ' is-dirty-field' : ''}`}
                                title={
                                  firstDirty || empDirty
                                    ? `변경 전: ${p._origFirstName || '-'} · ${p._origEmployeeId || '-'}`
                                    : `${p.firstName || '-'} · ${p.employeeId || '-'}`
                                }
                              >
                                {p.firstName || '-'} · {p.employeeId || '-'}
                              </div>

                              {p.isAgent ? (
                                <span
                                  className={`person-login-badge ${p.agentLogin ? 'has-login' : 'is-empty'}${loginDirty ? ' is-dirty-field' : ''}`}
                                  title={loginDirty ? `변경 전: ${p._origAgentLogin || '미지정'}` : p.agentLogin || '미지정'}
                                >
                                  <Headphones size={10} />
                                  {p.agentLogin || (loginDirty ? '해제 예정' : '미지정')}
                                </span>
                              ) : (
                                <span className="person-login-badge is-empty">비상담원</span>
                              )}
                              {(() => {
                                const idle = resolveRowIdle(row);
                                return idle && idle.idleDays > 0 ? (
                                  <div style={{ marginTop: 4 }}>
                                    <UnusedIdleBadge item={idle} compact />
                                  </div>
                                ) : null;
                              })()}
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div key="card" className="person-profile-grid tab-panel-enter">
                        {filteredUnifiedRows.map((row) => {
                          const isSelected = Boolean(selectedRowKeys[row.rowKey]);
                          const apDirty = Boolean(row.apDraft && row.apOrig && isApDraftDirty(row.apDraft, row.apOrig));
                          if (row.kind === 'ap_only' && row.apDraft) {
                            const d = row.apDraft;
                            const orgLbl = formatApOrgLabel(apContext?.orgs || [], d.orgId, d.agentPg);
                            const roleLbl = formatApRoleLabel(apContext?.roles || [], d.roleId, d.role);
                            return (
                              <div
                                key={row.rowKey}
                                data-person-rowkey={row.rowKey}
                                role="button"
                                tabIndex={0}
                                className={`person-profile-card is-ap-only${isSelected ? ' is-selected' : ''}${apDirty ? ' is-ap-dirty' : ''}`}
                                onClick={() => {
                                  if (performance.now() - lastMarqueeEndedAtRef.current < 160) return;
                                  openPropertyModal(row);
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    openPropertyModal(row);
                                  }
                                }}
                                title="AP 전용 계정 · 클릭하여 상세 조회/수정"
                              >
                                <div className="person-profile-head">
                                  {canEditStructural && (
                                    <label
                                      style={{ display: 'inline-flex', alignItems: 'center', cursor: 'pointer' }}
                                      onPointerDown={(e) => e.stopPropagation()}
                                      onClick={(e) => e.stopPropagation()}
                                      title="다중 선택"
                                    >
                                      <input
                                        type="checkbox"
                                        checked={isSelected}
                                        onChange={(e) => setRowChecked(row.rowKey, e.target.checked)}
                                      />
                                    </label>
                                  )}
                                  <div className="person-cm-avatar is-ap-only">
                                    <Shield size={19} />
                                  </div>
                                  <div className="person-profile-meta">
                                    <div className="person-profile-name">{d.agentNm || d.agentId}</div>
                                    <div className="person-profile-eid">AP ID: {d.agentId}</div>
                                  </div>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                                    {apDirty && (
                                      <span className="pill warn" style={{ fontSize: 10, padding: '1px 6px' }}>
                                        AP변경
                                      </span>
                                    )}
                                    {(() => {
                                      const idle = resolveRowIdle(row);
                                      return idle ? <UnusedIdleBadge item={idle} compact /> : null;
                                    })()}
                                    <span className="pill ap-only-pill" style={{ fontSize: 10.5, padding: '2px 7px' }}>
                                      AP 전용
                                    </span>
                                  </div>
                                </div>

                                <div className="person-profile-specs">
                                  <div className="person-profile-spec-item">
                                    <span className="k">사용자 ID</span>
                                    <span className="v mono">{d.agentId}</span>
                                  </div>
                                  <div className="person-profile-spec-item">
                                    <span className="k">AP 사용자명</span>
                                    <span className="v">{d.agentNm || '-'}</span>
                                  </div>
                                  <div className="person-profile-spec-item">
                                    <span className="k">팀 · PG</span>
                                    <span className="v">{orgLbl}</span>
                                  </div>
                                  <div className="person-profile-spec-item">
                                    <span className="k">등급 · 내선</span>
                                    <span className="v mono">{roleLbl} · {d.agentDN || '-'}</span>
                                  </div>
                                </div>

                                <div className="person-profile-foot">
                                  <span className={`person-login-badge is-ap-badge ${d.agentCtiId ? 'has-login' : 'is-empty'}`}>
                                    <Monitor size={10} />
                                    {d.agentCtiId ? `AP CTI: ${d.agentCtiId}` : 'AP CTI 미지정'}
                                  </span>
                                  <span style={{ fontSize: 11.5, color: 'var(--ap-fg, #6d28d9)', fontWeight: 600 }}>
                                    {apDirty ? 'AP 미저장 →' : canEditStructural ? 'AP 상세 편집 →' : 'AP 확인 →'}
                                  </span>
                                </div>
                              </div>
                            );
                          }

                          const p = row.person!;
                          const dirty = isExistingRowDirty(p);
                          const userDirty = p.userName !== p._origUserName;
                          const firstDirty = p.firstName !== p._origFirstName;
                          const lastDirty = p.lastName !== p._origLastName;
                          const empDirty = p.employeeId !== p._origEmployeeId;
                          const loginDirty = p.agentLogin !== p._origAgentLogin;
                          const apSummary = row.apDraft
                            ? `${formatApOrgLabel(apContext?.orgs || [], row.apDraft.orgId, row.apDraft.agentPg)} · ${formatApRoleLabel(apContext?.roles || [], row.apDraft.roleId, row.apDraft.role)}`
                            : '';
                          return (
                            <div
                              key={row.rowKey}
                              data-person-rowkey={row.rowKey}
                              role="button"
                              tabIndex={0}
                              className={`person-profile-card${isSelected ? ' is-selected' : ''}${dirty ? ' is-dirty' : ''}${apDirty ? ' is-ap-dirty' : ''}`}
                              onClick={() => {
                                if (performance.now() - lastMarqueeEndedAtRef.current < 160) return;
                                openPropertyModal(row);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  openPropertyModal(row);
                                }
                              }}
                              title={
                                canEditStructural
                                  ? '클릭: 상세/AP 편집 · 드래그: 다중 선택'
                                  : canEditLimited
                                    ? '클릭: First · User Name 수정'
                                    : '클릭: 상세 정보 확인'
                              }
                            >
                              <div className="person-profile-head">
                                {canEditStructural && (
                                  <label
                                    style={{ display: 'inline-flex', alignItems: 'center', cursor: 'pointer' }}
                                    onPointerDown={(e) => e.stopPropagation()}
                                    onClick={(e) => e.stopPropagation()}
                                    title="다중 선택"
                                  >
                                    <input
                                      type="checkbox"
                                      checked={isSelected}
                                      onChange={(e) => setRowChecked(row.rowKey, e.target.checked)}
                                    />
                                  </label>
                                )}
                                <div className={`person-cm-avatar ${p.isAgent ? 'is-agent' : 'is-general'}`}>
                                  {p.isAgent ? <Headphones size={19} /> : <User size={19} />}
                                </div>
                                <div className="person-profile-meta">
                                  <div className="person-profile-name">{p.userName || '-'}</div>
                                  <div className="person-profile-eid">ID: {p.employeeId || '-'}</div>
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                                  {(dirty || apDirty) && (
                                    <span className="pill warn" style={{ fontSize: 10, padding: '1px 6px' }}>
                                      {dirty && apDirty ? 'P+AP' : apDirty ? 'AP변경' : '변경됨'}
                                    </span>
                                  )}
                                  {row.apId && (
                                    <span className="pill ap-pill" style={{ fontSize: 10, padding: '2px 6px' }} title={apSummary}>
                                      AP
                                    </span>
                                  )}
                                  {(() => {
                                    const idle = resolveRowIdle(row);
                                    return idle ? <UnusedIdleBadge item={idle} compact /> : null;
                                  })()}
                                  <span
                                    className={`pill ${p.isAgent ? 'ok' : 'neutral'}`}
                                    style={{ fontSize: 10.5, padding: '2px 7px' }}
                                  >
                                    {p.isAgent ? 'Agent' : '일반'}
                                  </span>
                                </div>
                              </div>

                              <div className="person-profile-specs">
                                <div className={`person-profile-spec-item${firstDirty ? ' is-dirty-field' : ''}`}>
                                  <span className="k">First Name</span>
                                  <span className="v">{p.firstName || '-'}</span>
                                  {firstDirty && <span className="orig">기존: {p._origFirstName || '-'}</span>}
                                </div>
                                <div className={`person-profile-spec-item${lastDirty ? ' is-dirty-field' : ''}`}>
                                  <span className="k">Last Name</span>
                                  <span className="v">{p.lastName || '-'}</span>
                                  {lastDirty && <span className="orig">기존: {p._origLastName || '-'}</span>}
                                </div>
                                <div className={`person-profile-spec-item${empDirty ? ' is-dirty-field' : ''}`}>
                                  <span className="k">Employee ID</span>
                                  <span className="v mono">{p.employeeId || '-'}</span>
                                  {empDirty && <span className="orig mono">기존: {p._origEmployeeId || '-'}</span>}
                                </div>
                                <div className={`person-profile-spec-item${userDirty ? ' is-dirty-field' : ''}`}>
                                  <span className="k">User Name</span>
                                  <span className="v mono">{p.userName || '-'}</span>
                                  {userDirty && <span className="orig mono">기존: {p._origUserName || '-'}</span>}
                                </div>
                              </div>

                              <div className="person-profile-foot">
                                {p.isAgent ? (
                                  <span
                                    className={`person-login-badge ${p.agentLogin ? 'has-login' : 'is-empty'}${loginDirty ? ' is-dirty-field' : ''}`}
                                    title={loginDirty ? `기존: ${p._origAgentLogin || '미지정'}` : undefined}
                                  >
                                    <Headphones size={10} />
                                    {p.agentLogin
                                      ? `Login: ${p.agentLogin}`
                                      : loginDirty
                                        ? 'Login 해제 예정'
                                        : 'Login 미지정'}
                                  </span>
                                ) : (
                                  <span className="person-login-badge is-empty">Agent Login 미사용</span>
                                )}
                                <span style={{ fontSize: 11.5, color: dirty || apDirty ? 'var(--warn-fg, #b45309)' : 'var(--primary)', fontWeight: 600 }}>
                                  {dirty || apDirty ? '미저장 미리보기 →' : canEditLimited ? '상세 · AP 편집 →' : '상세 확인 →'}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </>
            ) : (() => {
              const showIdleCol = Boolean(canUnusedRead);
              const showApCol = Boolean(canViewAp && apContext?.supported && apContext.ok);
              const tableColSpan = (canEditStructural ? 7 : 6) + (showIdleCol ? 1 : 0) + (showApCol ? 1 : 0);
              return (
            <div key="excel" className="table-wrap is-fit tab-panel-enter" style={{ background: 'var(--surface)' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    {canEditStructural && (
                      <th style={{ width: 38, textAlign: 'center' }}>
                        <input
                          type="checkbox"
                          checked={
                            filteredUnifiedRows.length > 0 &&
                            filteredUnifiedRows.every((r) => Boolean(selectedRowKeys[r.rowKey]))
                          }
                          onChange={(e) => {
                            const checked = e.target.checked;
                            const next = { ...selectedRowKeys };
                            filteredUnifiedRows.forEach((r) => {
                              if (checked) next[r.rowKey] = true;
                              else delete next[r.rowKey];
                            });
                            setSelectedRowKeys(next);
                          }}
                        />
                      </th>
                    )}
                    {renderSortTh('Employee ID', 'employeeId')}
                    {renderSortTh('User Name', 'userName')}
                    {renderSortTh('First Name', 'firstName')}
                    {renderSortTh('Last Name', 'lastName')}
                    {renderSortTh('Agent', 'isAgent', { width: 88, textAlign: 'center' })}
                    {renderSortTh('Agent Login', 'agentLogin')}
                    {showIdleCol && renderSortTh('미사용 일수', 'idleDays', { width: 112, textAlign: 'center' })}
                    {showApCol && (
                      <th style={{ width: 122, textAlign: 'center' }}>AP 정보보기</th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {listBusy ? (
                    <tr>
                      <td colSpan={tableColSpan} style={{ textAlign: 'center', padding: 36, color: 'var(--muted)' }}>
                        <Loader2 size={16} className="spin" style={{ verticalAlign: 'middle', marginRight: 6 }} />
                        Person 목록 조회 중...
                      </td>
                    </tr>
                  ) : filteredUnifiedRows.length === 0 ? (
                    <tr>
                      <td colSpan={tableColSpan} style={{ textAlign: 'center', padding: 36, color: 'var(--muted)' }}>
                        조회된 계정이 없습니다.
                      </td>
                    </tr>
                  ) : (
                    filteredUnifiedRows.map((row, rowIdx) => {
                      const isSelected = Boolean(selectedRowKeys[row.rowKey]);
                      const isApExpanded = Boolean(apExpandedExcelKeys[row.rowKey]);
                      const apDirty = Boolean(row.apDraft && row.apOrig && isApDraftDirty(row.apDraft, row.apOrig));
                      const rowCount = filteredUnifiedRows.length;

                      if (row.kind === 'ap_only' && row.apDraft) {
                        const d = row.apDraft;
                        const orgLbl = formatApOrgLabel(apContext?.orgs || [], d.orgId, d.agentPg);
                        const roleLbl = formatApRoleLabel(apContext?.roles || [], d.roleId, d.role);
                        return (
                          <React.Fragment key={row.rowKey}>
                            <tr
                              className={`is-ap-only-row${canEditStructural && isSelected ? ' is-selected-row' : ''}${apDirty ? ' is-ap-dirty-row' : ''}`}
                              onPointerDown={(e) => {
                                if (!canEditStructural || e.button !== 0) return;
                                const target = e.target as HTMLElement;
                                if (target.closest('input, button, select, textarea')) return;
                                e.preventDefault();
                                const nextState = !isSelected;
                                rowDragRef.current = nextState ? 'select' : 'deselect';
                                setRowChecked(row.rowKey, nextState);
                              }}
                              onPointerEnter={() => {
                                if (!canEditStructural || rowDragRef.current === null) return;
                                setRowChecked(row.rowKey, rowDragRef.current === 'select');
                              }}
                            >
                              {canEditStructural && (
                                <td
                                  className="person-row-check-cell"
                                  style={{ textAlign: 'center' }}
                                  title="클릭 또는 드래그하여 여러 행 선택"
                                >
                                  <input
                                    type="checkbox"
                                    checked={isSelected}
                                    readOnly
                                    style={{ pointerEvents: 'none' }}
                                  />
                                </td>
                              )}
                              <td>
                                <span className="mono" style={{ fontWeight: 700, fontSize: 12, color: 'var(--ap-fg, #6d28d9)' }}>
                                  {d.agentId}
                                </span>
                              </td>
                              <td className={row.apOrig && d.agentNm.trim() !== row.apOrig.agentNm.trim() ? 'is-dirty-cell' : undefined}>
                                <input
                                  readOnly={!canEditStructural}
                                  className={`input sm${!canEditStructural ? ' is-locked-input' : ''}`}
                                  value={d.agentNm}
                                  onChange={(e) => updateApDraft(row.apId, { ...d, agentNm: e.target.value })}
                                  title="AP 사용자명 (agentNm)"
                                />
                              </td>
                              <td>
                                <span style={{ color: 'var(--muted)', fontSize: 11.5 }}>-</span>
                              </td>
                              <td>
                                <span style={{ color: 'var(--muted)', fontSize: 11.5 }}>
                                  {orgLbl} · {roleLbl}
                                </span>
                              </td>
                              <td style={{ textAlign: 'center', userSelect: 'none' }}>
                                <span className="pill ap-only-pill">AP 전용</span>
                              </td>
                              <td>
                                <span className={`person-login-badge is-ap-badge ${d.agentCtiId ? 'has-login' : 'is-empty'}`}>
                                  <Monitor size={10} />
                                  {d.agentCtiId ? `CTI: ${d.agentCtiId}` : 'CTI 미지정'}
                                </span>
                              </td>
                              {showIdleCol && (
                                <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
                                  {(() => {
                                    const idle = resolveRowIdle(row);
                                    return idle ? (
                                      <UnusedIdleBadge item={idle} compact />
                                    ) : (
                                      <span style={{ color: 'var(--muted)', fontSize: 11 }}>-</span>
                                    );
                                  })()}
                                </td>
                              )}
                              {showApCol && (
                                <td style={{ textAlign: 'center' }}>
                                  <button
                                    type="button"
                                    className={`btn xs ap-expand-btn${isApExpanded ? ' is-open' : ''}${apDirty ? ' is-dirty' : ''}`}
                                    onClick={() =>
                                      setApExpandedExcelKeys((prev) => ({
                                        ...prev,
                                        [row.rowKey]: !prev[row.rowKey],
                                      }))
                                    }
                                  >
                                    {isApExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                                    <span>AP 상세</span>
                                    {apDirty && <span className="ap-dot" />}
                                  </button>
                                </td>
                              )}
                            </tr>
                            {isApExpanded && apContext && (
                              <tr className="ap-detail-expand-row">
                                <td colSpan={tableColSpan}>
                                  <ApAccountPanel
                                    compact
                                    draft={d}
                                    orig={row.apOrig}
                                    apContext={apContext}
                                    canEdit={canEditStructural}
                                    linkedPerson={null}
                                    busy={apSaveBusy || manageBusy}
                                    pwResetBusy={apPwResetBusy}
                                    onChange={(nextDraft) => updateApDraft(row.apId, nextDraft)}
                                    onResetRow={() => resetApDraftRow(row.apId)}
                                    onRequestResetPassword={(agentId, agentNm) => setApPwResetTarget({ agentId, agentNm })}
                                  />
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      }

                      const p = row.person!;
                      const empDirty = p.employeeId !== p._origEmployeeId;
                      const userDirty = p.userName !== p._origUserName;
                      const firstDirty = p.firstName !== p._origFirstName;
                      const lastDirty = p.lastName !== p._origLastName;
                      const loginDirty = p.agentLogin !== p._origAgentLogin;
                      return (
                        <React.Fragment key={row.rowKey}>
                          <tr
                            className={`${canEditStructural && isSelected ? 'is-selected-row' : ''}${apDirty ? ' is-ap-dirty-row' : ''}`}
                            onPointerDown={(e) => {
                              if (!canEditStructural || e.button !== 0) return;
                              const target = e.target as HTMLElement;
                              if (target.closest('input, button, select, textarea')) return;
                              e.preventDefault();
                              const nextState = !isSelected;
                              rowDragRef.current = nextState ? 'select' : 'deselect';
                              setRowChecked(row.rowKey, nextState);
                            }}
                            onPointerEnter={() => {
                              if (!canEditStructural || rowDragRef.current === null) return;
                              setRowChecked(row.rowKey, rowDragRef.current === 'select');
                            }}
                          >
                            {canEditStructural && (
                              <td
                                className="person-row-check-cell"
                                style={{ textAlign: 'center' }}
                                title="클릭 또는 드래그하여 여러 행 선택"
                              >
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  readOnly
                                  style={{ pointerEvents: 'none' }}
                                />
                              </td>
                            )}
                            <td className={empDirty ? 'is-dirty-cell' : undefined}>
                              <input
                                data-grid-id="lookup"
                                data-grid-row={rowIdx}
                                data-grid-col={0}
                                readOnly={!canEditStructural}
                                className={`input sm mono${!canEditStructural ? ' is-locked-input' : ''}`}
                                value={p.employeeId}
                                onChange={(e) => updateExistingRow(p._rowKey, { employeeId: e.target.value })}
                                onKeyDown={(e) => handleGridCellKeyDown(e, 'lookup', rowIdx, 0, rowCount, 5)}
                              />
                            </td>
                            <td className={userDirty ? 'is-dirty-cell' : undefined}>
                              <input
                                data-grid-id="lookup"
                                data-grid-row={rowIdx}
                                data-grid-col={1}
                                readOnly={!canEditLimited}
                                className={`input sm${!canEditLimited ? ' is-locked-input' : ''}`}
                                value={p.userName}
                                onChange={(e) => updateExistingRow(p._rowKey, { userName: e.target.value })}
                                onKeyDown={(e) => handleGridCellKeyDown(e, 'lookup', rowIdx, 1, rowCount, 5)}
                              />
                            </td>
                            <td className={firstDirty ? 'is-dirty-cell' : undefined}>
                              <input
                                data-grid-id="lookup"
                                data-grid-row={rowIdx}
                                data-grid-col={2}
                                readOnly={!canEditLimited}
                                className={`input sm${!canEditLimited ? ' is-locked-input' : ''}`}
                                value={p.firstName}
                                onChange={(e) => updateExistingRow(p._rowKey, { firstName: e.target.value })}
                                onKeyDown={(e) => handleGridCellKeyDown(e, 'lookup', rowIdx, 2, rowCount, 5)}
                              />
                            </td>
                            <td className={lastDirty ? 'is-dirty-cell' : undefined}>
                              <input
                                data-grid-id="lookup"
                                data-grid-row={rowIdx}
                                data-grid-col={3}
                                readOnly={!canEditStructural}
                                className={`input sm${!canEditStructural ? ' is-locked-input' : ''}`}
                                value={p.lastName}
                                onChange={(e) => updateExistingRow(p._rowKey, { lastName: e.target.value })}
                                onKeyDown={(e) => handleGridCellKeyDown(e, 'lookup', rowIdx, 3, rowCount, 5)}
                              />
                            </td>
                            <td style={{ textAlign: 'center', cursor: canEditStructural ? 'pointer' : 'default', userSelect: 'none' }}>
                              <span className={`pill ${p.isAgent ? 'ok' : 'neutral'}`}>
                                {p.isAgent ? 'Agent' : '일반'}
                              </span>
                            </td>
                            <td className={loginDirty ? 'is-dirty-cell' : undefined}>
                              {p.isAgent ? (
                                canEditStructural ? (
                                  <button
                                    data-grid-id="lookup"
                                    data-grid-row={rowIdx}
                                    data-grid-col={4}
                                    type="button"
                                    className={`person-login-trigger ${loginDirty ? 'is-dirty' : ''}`}
                                    onKeyDown={(e) => handleGridCellKeyDown(e, 'lookup', rowIdx, 4, rowCount, 5)}
                                    onClick={() => {
                                      const targets =
                                        selectedExistingAgentRows.length > 1 && isSelected
                                          ? selectedExistingAgentRows
                                          : [p];
                                      openLookupLoginPickerPopup(targets);
                                    }}
                                    title={
                                      selectedExistingAgentRows.length > 1 && isSelected
                                        ? `선택된 ${selectedExistingAgentRows.length}명의 Agent Login 일괄 분배·수정`
                                        : '클릭하여 Agent Login 변경 또는 삭제'
                                    }
                                  >
                                    <span className="mono" style={{ fontWeight: p.agentLogin ? 700 : 500 }}>
                                      {p.agentLogin ? p.agentLogin : loginDirty ? '삭제 예정' : '미지정 (선택)'}
                                    </span>
                                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                      {loginDirty && (
                                        <span className="pill warn" style={{ fontSize: 10, padding: '1px 5px' }}>
                                          {p.agentLogin ? '변경' : '해제'}
                                        </span>
                                      )}
                                      <Grid size={12} style={{ color: 'var(--muted)' }} />
                                    </span>
                                  </button>
                                ) : (
                                  <span className={`person-login-badge ${p.agentLogin ? 'has-login' : 'is-empty'}`}>
                                    <Headphones size={10} />
                                    {p.agentLogin || '미지정'}
                                  </span>
                                )
                              ) : (
                                <span style={{ color: 'var(--muted)', fontSize: 11.5 }}>비상담원</span>
                              )}
                            </td>
                            {showIdleCol && (
                              <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
                                {(() => {
                                  const idle = resolveRowIdle(row);
                                  return idle ? (
                                    <UnusedIdleBadge item={idle} compact />
                                  ) : (
                                    <span style={{ color: 'var(--muted)', fontSize: 11 }}>-</span>
                                  );
                                })()}
                              </td>
                            )}
                            {showApCol && (
                              <td style={{ textAlign: 'center' }}>
                                {row.apDraft ? (
                                  <button
                                    type="button"
                                    className={`btn xs ap-expand-btn${isApExpanded ? ' is-open' : ''}${apDirty ? ' is-dirty' : ''}`}
                                    onClick={() =>
                                      setApExpandedExcelKeys((prev) => ({
                                        ...prev,
                                        [row.rowKey]: !prev[row.rowKey],
                                      }))
                                    }
                                  >
                                    {isApExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                                    <span>AP 상세</span>
                                    {apDirty && <span className="ap-dot" />}
                                  </button>
                                ) : (
                                  <span style={{ color: 'var(--muted)', fontSize: 11 }}>미연동</span>
                                )}
                              </td>
                            )}
                          </tr>
                          {showApCol && isApExpanded && row.apDraft && apContext && (
                            <tr className="ap-detail-expand-row">
                              <td colSpan={tableColSpan}>
                                <ApAccountPanel
                                  compact
                                  draft={row.apDraft}
                                  orig={row.apOrig}
                                  apContext={apContext}
                                  canEdit={canEditStructural}
                                  linkedPerson={{
                                    employeeId: p.employeeId,
                                    userName: p.userName,
                                    isAgent: p.isAgent,
                                    agentLogin: p.agentLogin,
                                  }}
                                  busy={apSaveBusy || manageBusy}
                                  pwResetBusy={apPwResetBusy}
                                  onChange={(nextDraft) => updateApDraft(row.apId, nextDraft)}
                                  onResetRow={() => resetApDraftRow(row.apId)}
                                  onRequestResetPassword={(agentId, agentNm) => setApPwResetTarget({ agentId, agentNm })}
                                />
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
              );
            })()}
          </div>
        )}
      </div>

      {/* ==================== MODAL 1: Person 등록 (Progressive Disclosure) ==================== */}
      {createOpen && (
        <div className="modal-backdrop" onClick={() => !createBusy && setCreateOpen(false)}>
          <div className="modal-card" style={{ width: 920 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <UserPlus size={16} style={{ color: 'var(--primary)' }} />
                <span style={{ fontWeight: 700 }}>Person 등록</span>
                {regCustomerName && !changingRegCenter && (
                  <span className="pill ok">
                    {regCustomerName}
                    {regStep === 'preset' && allowedCustomers.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setChangingRegCenter(true)}
                        style={{
                          marginLeft: 4,
                          border: 'none',
                          background: 'transparent',
                          color: 'inherit',
                          textDecoration: 'underline',
                          cursor: 'pointer',
                          fontSize: 11,
                          padding: 0,
                        }}
                      >
                        변경
                      </button>
                    )}
                  </span>
                )}
              </div>
              <button type="button" className="btn xs" disabled={createBusy} onClick={() => setCreateOpen(false)}>
                <X size={12} /> 닫기
              </button>
            </div>

            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {/* Step 1: Center Selector (shown if not picked or user clicked '변경') */}
              {!regCustomerName || changingRegCenter ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 13 }}>
                      <Building2 size={15} style={{ color: 'var(--primary)' }} />
                      <span>1단계 · 센터 선택</span>
                    </div>
                    {regCustomerName && (
                      <button type="button" className="btn xs" onClick={() => setChangingRegCenter(false)}>
                        취소
                      </button>
                    )}
                  </div>

                  <div style={{ position: 'relative' }}>
                    <Search size={14} style={{ position: 'absolute', left: 10, top: 8, color: 'var(--muted)' }} />
                    <input
                      className="input sm"
                      style={{ paddingLeft: 30 }}
                      value={regCustSearch}
                      onChange={(e) => setRegCustSearch(e.target.value)}
                      placeholder="등록할 센터 검색..."
                      autoFocus
                    />
                  </div>

                  <div className="ag-center-picker-grid" style={{ maxHeight: 320, overflow: 'auto' }}>
                    {filteredRegCustomers.map((c) => (
                      <button
                        key={c.name}
                        type="button"
                        className={`ag-center-pick-btn ${regCustomerName === c.name ? 'active' : ''}`}
                        onClick={() => selectRegCenter(c.name)}
                      >
                        <span className="ag-center-pick-name">{c.name}</span>
                        {c.floor && <span className="ag-center-pick-floor">{c.floor}</span>}
                      </button>
                    ))}
                  </div>
                </div>
              ) : regStep === 'preset' ? (
                /* Step 2: Person 프리셋 설정 */
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.3fr 1fr', gap: 10 }}>
                    <div>
                      <label className="field-label">Employee ID 접두어</label>
                      <input
                        className="input mono"
                        value={prefix}
                        onChange={(e) => setPrefix(e.target.value)}
                        placeholder="예: GSN, PTEST"
                        autoFocus
                      />
                    </div>
                    <div>
                      <label className="field-label">번호 / 범위 (공백·쉼표 구분, 범위 ~)</label>
                      <input
                        className="input mono"
                        value={seqSpec}
                        onChange={(e) => setSeqSpec(e.target.value)}
                        placeholder="예: 001~010"
                      />
                    </div>
                    <div>
                      <label className="field-label">Last Name</label>
                      <input
                        className="input"
                        value={lastName}
                        onChange={(e) => setLastName(e.target.value)}
                        placeholder={regCustomerName}
                      />
                    </div>
                  </div>

                  {/* Separate Name Input Popup Trigger + Is Agent Switch */}
                  <div className="prov-param-strip">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="btn sm"
                        onClick={() => {
                          setNameDraft(manualNames);
                          setNamePopupOpen(true);
                        }}
                      >
                        <Edit3 size={13} /> 상담원 이름 직접 입력
                      </button>

                      {presetValidation.usingSameAsEmp ? (
                        <span style={{ color: 'var(--muted)', fontSize: 12 }}>
                          입력 없음 → <strong>User Name / First Name = Employee ID 동일</strong> 적용
                        </span>
                      ) : (
                        <span className="pill ok">
                          이름 직접 입력됨 ({parseManualNameList(manualNames).length}명)
                          <button
                            type="button"
                            onClick={() => setManualNames('')}
                            style={{
                              marginLeft: 4,
                              border: 'none',
                              background: 'transparent',
                              color: 'inherit',
                              cursor: 'pointer',
                              padding: 0,
                              textDecoration: 'underline',
                              fontSize: 11,
                            }}
                          >
                            초기화
                          </button>
                        </span>
                      )}
                    </div>

                    <PillSwitch
                      checked={isAgentRule}
                      label="Is Agent (상담원 계정)"
                      onChange={setIsAgentRule}
                    />
                  </div>

                  {/* Syntax validation errors */}
                  {hasTypedAnyPreset && presetValidation.errors.length > 0 && (
                    <div className="prov-error-banner">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
                        <AlertTriangle size={14} />
                        <span>입력 문법 오류가 있습니다 ({presetValidation.errors.length}건)</span>
                      </div>
                      <ul style={{ margin: '2px 0 0 18px', padding: 0, lineHeight: 1.5 }}>
                        {presetValidation.errors.map((err, i) => (
                          <li key={i}>{err}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Valid Summary Strip */}
                  {presetValidation.ok && (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: 8,
                        padding: '10px 12px',
                        borderRadius: 8,
                        background: 'var(--ok-bg)',
                        border: '1px solid var(--ok-border)',
                        color: 'var(--ok-fg)',
                        fontSize: 12.5,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <CheckCircle2 size={15} />
                        <span>
                          문법 검사 통과 · 총 <strong>{presetValidation.empIds.length}명</strong> (
                          <span className="mono">
                            {presetValidation.empIds[0]}
                            {presetValidation.empIds.length > 1
                              ? ` ~ ${presetValidation.empIds[presetValidation.empIds.length - 1]}`
                              : ''}
                          </span>
                          )
                        </span>
                      </div>
                      <button type="button" className="btn primary" onClick={handleGoToPreview}>
                        생성 미리보기 →
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                /* Step 3: 생성 미리보기 화면 (Config 생성 옵션 & 실행 포함) */
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      {!createResult && (
                        <button
                          type="button"
                          className="btn xs"
                          disabled={createBusy}
                          onClick={() => setRegStep('preset')}
                        >
                          ← 프리셋 수정
                        </button>
                      )}
                      <strong style={{ fontSize: 13 }}>생성 미리보기 ({staging.length}명)</strong>
                    </div>

                    {/* Config Creation Options inside Preview */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <PillSwitch
                        checked={doGeneral}
                        disabled={createBusy || Boolean(createResult)}
                        label="기본 정보 생성"
                        onChange={setDoGeneral}
                      />
                      <PillSwitch
                        checked={doAgentLogin}
                        disabled={createBusy || Boolean(createResult)}
                        label="Agent Login 연결"
                        onChange={setDoAgentLogin}
                      />
                    </div>
                  </div>

                  {/* Validation / Duplicate Check Status Banner */}
                  {!createResult && (
                    previewCheckBusy ? (
                      <div className="prov-param-strip">
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          <Loader2 size={14} className="spin" /> 중복 및 입력 오류 검사 중...
                        </span>
                      </div>
                    ) : previewDiagnostics.totalIssues > 0 ? (
                      <div
                        className="prov-error-banner"
                        style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <AlertTriangle size={14} />
                          <span>
                            미리보기 오류/중복이 {previewDiagnostics.totalIssues}건 있습니다. 빨간색 표시 행을 수정하거나 제외한 뒤 재확인하세요.
                          </span>
                        </div>
                        <button
                          type="button"
                          className="btn xs"
                          onClick={() => runPreviewDuplicateCheck(regCustomerName, staging)}
                        >
                          <RefreshCw size={11} /> 중복 재확인
                        </button>
                      </div>
                    ) : !doGeneral && !doAgentLogin ? (
                      <div className="prov-error-banner">
                        <span>기본 정보 생성 또는 Agent Login 연결 중 하나 이상을 켜주세요.</span>
                      </div>
                    ) : (
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          flexWrap: 'wrap',
                          gap: 8,
                          padding: '9px 12px',
                          borderRadius: 7,
                          background: 'var(--ok-bg)',
                          border: '1px solid var(--ok-border)',
                          color: 'var(--ok-fg)',
                          fontSize: 12.5,
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <CheckCircle2 size={15} />
                          <span>
                            미리보기 오류 없음 —{' '}
                            {doAgentLogin && agentRows.length > 0
                              ? `Agent Login 분배 (${assignedLoginCount}/${agentRows.length}명) 또는 바로 생성할 수 있습니다.`
                              : '이대로 생성을 진행할 수 있습니다.'}
                          </span>
                        </div>
                        {doAgentLogin && agentRows.length > 0 && (
                          <button
                            type="button"
                            className="btn sm oxe"
                            disabled={createBusy}
                            onClick={openLoginPickerPopup}
                          >
                            <Grid size={13} /> Agent Login 선택 · 분배 ({assignedLoginCount}/{agentRows.length})
                          </button>
                        )}
                      </div>
                    )
                  )}

                  {/* Preview Table */}
                  <div className="table-wrap" style={{ maxHeight: 330 }}>
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th style={{ width: 34 }}>#</th>
                          <th>Employee ID</th>
                          <th>User Name</th>
                          <th>First Name</th>
                          <th>Last Name</th>
                          <th style={{ width: 76, textAlign: 'center' }}>Agent</th>
                          <th>Agent Login</th>
                          <th style={{ width: 42 }}></th>
                        </tr>
                      </thead>
                      <tbody>
                        {staging.map((row, idx) => {
                          const errs = previewDiagnostics.rowErrors[idx] || [];
                          return (
                            <tr
                              key={idx}
                              style={errs.length > 0 ? { background: 'var(--err-bg)' } : undefined}
                              title={errs.join(', ')}
                            >
                              <td className="mono">{idx + 1}</td>
                              <td>
                                <input
                                  data-grid-id="preview"
                                  data-grid-row={idx}
                                  data-grid-col={0}
                                  className="input sm mono"
                                  disabled={Boolean(createResult)}
                                  value={row.employeeId}
                                  onChange={(e) =>
                                    setStaging((p) => p.map((r, i) => (i === idx ? { ...r, employeeId: e.target.value } : r)))
                                  }
                                  onKeyDown={(e) => handleGridCellKeyDown(e, 'preview', idx, 0, staging.length, 4)}
                                />
                              </td>
                              <td>
                                <input
                                  data-grid-id="preview"
                                  data-grid-row={idx}
                                  data-grid-col={1}
                                  className="input sm"
                                  disabled={Boolean(createResult)}
                                  value={row.userName}
                                  onChange={(e) =>
                                    setStaging((p) => p.map((r, i) => (i === idx ? { ...r, userName: e.target.value } : r)))
                                  }
                                  onKeyDown={(e) => handleGridCellKeyDown(e, 'preview', idx, 1, staging.length, 4)}
                                />
                              </td>
                              <td>
                                <input
                                  data-grid-id="preview"
                                  data-grid-row={idx}
                                  data-grid-col={2}
                                  className="input sm"
                                  disabled={Boolean(createResult)}
                                  value={row.firstName}
                                  onChange={(e) =>
                                    setStaging((p) => p.map((r, i) => (i === idx ? { ...r, firstName: e.target.value } : r)))
                                  }
                                  onKeyDown={(e) => handleGridCellKeyDown(e, 'preview', idx, 2, staging.length, 4)}
                                />
                              </td>
                              <td>
                                <input
                                  data-grid-id="preview"
                                  data-grid-row={idx}
                                  data-grid-col={3}
                                  className="input sm"
                                  disabled={Boolean(createResult)}
                                  value={row.lastName}
                                  onChange={(e) =>
                                    setStaging((p) => p.map((r, i) => (i === idx ? { ...r, lastName: e.target.value } : r)))
                                  }
                                  onKeyDown={(e) => handleGridCellKeyDown(e, 'preview', idx, 3, staging.length, 4)}
                                />
                              </td>
                              <td style={{ textAlign: 'center' }}>
                                <button
                                  type="button"
                                  disabled={Boolean(createResult)}
                                  className={`pill ${row.isAgent ? 'ok' : 'neutral'}`}
                                  style={{ cursor: createResult ? 'default' : 'pointer' }}
                                  onClick={() =>
                                    setStaging((p) =>
                                      p.map((r, i) =>
                                        i === idx
                                          ? { ...r, isAgent: !r.isAgent, agentLogin: !r.isAgent ? r.agentLogin : '' }
                                          : r
                                      )
                                    )
                                  }
                                >
                                  {row.isAgent ? 'Agent' : '일반'}
                                </button>
                              </td>
                              <td
                                onDragOver={(e) => {
                                  if (dragLoginRowIdx === null || !row.isAgent || createResult) return;
                                  e.preventDefault();
                                  e.dataTransfer.dropEffect = 'move';
                                  if (dropTargetRowIdx !== idx) setDropTargetRowIdx(idx);
                                }}
                                onDragLeave={() => {
                                  if (dropTargetRowIdx === idx) setDropTargetRowIdx(null);
                                }}
                                onDrop={(e) => {
                                  e.preventDefault();
                                  if (dragLoginRowIdx !== null && row.isAgent && !createResult) {
                                    swapStagingLogins(dragLoginRowIdx, idx);
                                  }
                                  setDragLoginRowIdx(null);
                                  setDropTargetRowIdx(null);
                                }}
                              >
                                {row.isAgent ? (
                                  <div
                                    className={`person-drop-cell ${dropTargetRowIdx === idx && dragLoginRowIdx !== idx ? 'is-over' : ''}`}
                                  >
                                    <span
                                      draggable={!createResult}
                                      onDragStart={(e) => {
                                        if (createResult) {
                                          e.preventDefault();
                                          return;
                                        }
                                        setDragLoginRowIdx(idx);
                                        e.dataTransfer.effectAllowed = 'move';
                                        e.dataTransfer.setData('text/plain', String(idx));
                                      }}
                                      onDragEnd={() => {
                                        setDragLoginRowIdx(null);
                                        setDropTargetRowIdx(null);
                                      }}
                                      className={`person-drag-chip ${row.agentLogin ? '' : 'is-empty'}`}
                                      style={{
                                        opacity: dragLoginRowIdx === idx ? 0.45 : 1,
                                        cursor: createResult ? 'default' : 'grab',
                                      }}
                                      title={createResult ? undefined : '드래그하여 다른 상담원 행과 Agent Login 교체'}
                                    >
                                      {!createResult && <GripVertical size={11} />}
                                      {row.agentLogin || '미지정'}
                                    </span>
                                  </div>
                                ) : (
                                  <span style={{ color: 'var(--muted)', fontSize: 11 }}>-</span>
                                )}
                                {errs.length > 0 && (
                                  <div style={{ color: 'var(--err-fg)', fontSize: 10.5, marginTop: 2 }}>
                                    {errs.join(' · ')}
                                  </div>
                                )}
                              </td>
                              <td>
                                {!createResult && (
                                  <button
                                    type="button"
                                    className="btn xs"
                                    onClick={() => setStaging((p) => p.filter((_, i) => i !== idx))}
                                  >
                                    <Trash2 size={11} />
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Execution Result Summary inside Modal */}
                  {createResult && (
                    <div
                      className={createResult.failed.length > 0 ? 'prov-error-banner' : 'prov-trail-done'}
                      style={{ padding: '10px 12px' }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700 }}>
                        <CheckCircle2 size={15} />
                        <span>
                          생성 완료 {createResult.createdItems.length}건 · 건너뜀 {createResult.skipped.length}건 · 실패{' '}
                          {createResult.failed.length}건
                        </span>
                      </div>
                      {createResult.failed.length > 0 && (
                        <div style={{ fontSize: 11.5, marginTop: 4 }}>
                          {createResult.failed.map((f, idx) => (
                            <div key={idx}>• {f.userName || f.employeeId}: {f.reason}</div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="modal-footer">
              <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                {regCustomerName
                  ? `${regCustomerName} 센터 신규 등록`
                  : '1단계: 센터 선택 → 2단계: 프리셋 → 3단계: 미리보기 · Login 분배 · 생성'}
              </div>

              <div style={{ display: 'flex', gap: 8 }}>
                {createResult ? (
                  <button type="button" className="btn sm primary" onClick={handleFinishCreateModal}>
                    완료 (조회 화면으로)
                  </button>
                ) : (
                  <>
                    {regStep === 'preview' && previewDiagnostics.ok && (
                      <button
                        type="button"
                        className="btn sm primary"
                        disabled={createBusy}
                        onClick={handleExecuteCreate}
                      >
                        {createBusy ? (
                          <>
                            <Loader2 size={13} className="spin" /> 생성 중...
                          </>
                        ) : (
                          <>
                            <UserCheck size={13} /> 이대로 생성하기 ({staging.length}명)
                          </>
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn sm"
                      disabled={createBusy}
                      onClick={() => setCreateOpen(false)}
                    >
                      취소
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL 2: 상담원 이름 직접 입력 서브 팝업 ==================== */}
      {namePopupOpen && (
        <div className="modal-backdrop sub" onClick={() => setNamePopupOpen(false)}>
          <div className="modal-card" style={{ width: 640 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Edit3 size={15} style={{ color: 'var(--primary)' }} />
                <span style={{ fontWeight: 700 }}>상담원 이름 직접 입력</span>
                {presetValidation.empIds.length > 0 && (
                  <span className="pill neutral">번호 {presetValidation.empIds.length}건</span>
                )}
              </div>
              <button type="button" className="btn xs" onClick={() => setNamePopupOpen(false)}>
                닫기
              </button>
            </div>

            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                줄바꿈 또는 쉼표(,)로 상담원 이름을 입력하세요. 비워두면 User Name / First Name이 Employee ID와 동일하게 생성됩니다.
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div>
                  <label className="field-label">이름 목록 입력 ({namePopupList.length}명)</label>
                  <textarea
                    className="textarea"
                    rows={10}
                    value={nameDraft}
                    onChange={(e) => setNameDraft(e.target.value)}
                    placeholder={'홍길동\n김철수\n이영희'}
                    autoFocus
                  />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}>
                  <label className="field-label">매칭 미리보기</label>
                  <div
                    className="console-box"
                    style={{ flex: 1, maxHeight: 215, fontSize: 11.5, lineHeight: 1.65 }}
                  >
                    {presetValidation.empIds.length === 0
                      ? '먼저 번호/범위를 입력하면 Employee ID와 순서대로 매칭됩니다.'
                      : presetValidation.empIds
                          .map(
                            (eid, idx) =>
                              `${idx + 1}. ${eid}  →  ${namePopupList[idx] || '(ID 동일: ' + eid + ')'}`
                          )
                          .join('\n')}
                  </div>
                </div>
              </div>
            </div>

            <div className="modal-footer">
              <button
                type="button"
                className="btn sm"
                onClick={() => {
                  setNameDraft('');
                  setManualNames('');
                  setNamePopupOpen(false);
                }}
              >
                비우고 ID 동일 사용
              </button>
              <button
                type="button"
                className="btn sm primary"
                onClick={() => {
                  setManualNames(nameDraft);
                  setNamePopupOpen(false);
                }}
              >
                이름 적용 ({namePopupList.length}명)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL 3: Agent Login 선택 · 분배 / 일괄·개별 변경 서브 팝업 ==================== */}
      {/* ==================== MODAL 2.5: CM Properties Style Detail Editor ==================== */}
      {propertyModal && (() => {
        const isApOnly = propertyModal.kind === 'ap_only';
        const firstDirty = !isApOnly && propertyModal.firstName !== propertyModal.origFirstName;
        const lastDirty = !isApOnly && propertyModal.lastName !== propertyModal.origLastName;
        const empDirty = !isApOnly && propertyModal.employeeId !== propertyModal.originalEmployeeId;
        const userDirty = !isApOnly && propertyModal.userName !== propertyModal.originalUserName;
        const loginDirty = !isApOnly && propertyModal.agentLogin !== propertyModal.origAgentLogin;
        const canEditInModal = isApOnly ? canEditStructural : canEditLimited;
        const apSummaryText = propertyModal.apDraft && apContext
          ? `${formatApOrgLabel(apContext.orgs, propertyModal.apDraft.orgId, propertyModal.apDraft.agentPg)} · ${formatApRoleLabel(apContext.roles, propertyModal.apDraft.roleId, propertyModal.apDraft.role)} · CTI ${propertyModal.apDraft.agentCtiId || '미지정'}`
          : '';
        return (
          <div className="modal-backdrop" onClick={() => setPropertyModal(null)}>
            <div
              className="modal-card person-prop-modal"
              style={propertyModal.apExpanded && propertyModal.apDraft ? { width: 760, maxWidth: 'calc(100vw - 32px)' } : undefined}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="modal-header">
                <div className="person-prop-header-wrap">
                  <div className={`person-cm-avatar ${isApOnly ? 'is-ap-only' : propertyModal.isAgent ? 'is-agent' : 'is-general'}`}>
                    {isApOnly ? <Shield size={20} /> : propertyModal.isAgent ? <Headphones size={20} /> : <User size={20} />}
                  </div>
                  <div className="person-prop-header-text">
                    <div className="person-prop-title">
                      {isApOnly
                        ? `${propertyModal.apDraft?.agentNm || propertyModal.apId} (${propertyModal.apId}) · AP Properties`
                        : `${propertyModal.firstName || propertyModal.userName} ${propertyModal.lastName ? `${propertyModal.lastName} ` : ''}(${propertyModal.userName || '-'}) Properties`}
                    </div>
                    <div className="person-prop-subtitle" style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <span>
                        {customerName} ·{' '}
                        {isApOnly
                          ? 'AP 전용 계정'
                          : `${propertyModal.isAgent ? 'Agent 계정' : '일반 Person 계정'}${propertyModal.apId ? ` + AP(${propertyModal.apId})` : ''}`}
                      </span>
                      {!canEditInModal && (
                        <span className="pill neutral" style={{ fontSize: 10.5, padding: '1px 6px' }}>
                          확인 전용
                        </span>
                      )}
                      {!isApOnly && hasTempGrant && (
                        <span className="pill ok" style={{ fontSize: 10.5, padding: '1px 6px' }}>
                          임시 수정 ({formatCountdown(tempRemainingSec)} · First/User Name만)
                        </span>
                      )}
                      {canEditInModal && propertyModalDirty && (
                        <span className="pill warn" style={{ fontSize: 10.5, padding: '1px 6px' }}>
                          변경 미리보기
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn xs"
                  onClick={() => setPropertyModal(null)}
                >
                  <X size={12} /> 닫기
                </button>
              </div>

              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {!isApOnly && (
                  <>
                    <div className="person-prop-fieldset">
                      <span className="person-prop-legend">기본 정보 (General)</span>
                      <div className="person-prop-grid">
                        <label className="person-prop-row">
                          <span className="person-prop-label">First:</span>
                          <div className="person-prop-field-wrap">
                            <input
                              className={`person-prop-input${firstDirty ? ' is-dirty' : ''}${!canEditLimited ? ' is-locked' : ''}`}
                              readOnly={!canEditLimited}
                              value={propertyModal.firstName}
                              onChange={(e) => {
                                if (!canEditLimited) return;
                                setPropertyModal((prev) => (prev ? { ...prev, firstName: e.target.value } : null));
                              }}
                              placeholder="First Name"
                            />
                            {firstDirty && (
                              <span className="person-prop-diff">변경 전: {propertyModal.origFirstName || '(없음)'}</span>
                            )}
                          </div>
                        </label>
                        <label className="person-prop-row">
                          <span className="person-prop-label">
                            Last:{hasTempGrant && <Lock size={10} style={{ marginLeft: 3, verticalAlign: 'middle', opacity: 0.7 }} />}
                          </span>
                          <div className="person-prop-field-wrap">
                            <input
                              className={`person-prop-input${lastDirty ? ' is-dirty' : ''}${!canEditStructural ? ' is-locked' : ''}`}
                              readOnly={!canEditStructural}
                              value={propertyModal.lastName}
                              onChange={(e) => {
                                if (!canEditStructural) return;
                                setPropertyModal((prev) => (prev ? { ...prev, lastName: e.target.value } : null));
                              }}
                              placeholder="Last Name"
                            />
                            {lastDirty && (
                              <span className="person-prop-diff">변경 전: {propertyModal.origLastName || '(없음)'}</span>
                            )}
                          </div>
                        </label>
                        <label className="person-prop-row">
                          <span className="person-prop-label">
                            Employee ID:{hasTempGrant && <Lock size={10} style={{ marginLeft: 3, verticalAlign: 'middle', opacity: 0.7 }} />}
                          </span>
                          <div className="person-prop-field-wrap">
                            <input
                              className={`person-prop-input mono${empDirty ? ' is-dirty' : ''}${!canEditStructural ? ' is-locked' : ''}`}
                              readOnly={!canEditStructural}
                              value={propertyModal.employeeId}
                              onChange={(e) => {
                                if (!canEditStructural) return;
                                setPropertyModal((prev) => (prev ? { ...prev, employeeId: e.target.value } : null));
                              }}
                              placeholder="Employee ID"
                            />
                            {empDirty && (
                              <span className="person-prop-diff mono">
                                변경 전: {propertyModal.originalEmployeeId || '(없음)'}
                              </span>
                            )}
                          </div>
                        </label>
                      </div>
                    </div>

                    <div className="person-prop-fieldset">
                      <span className="person-prop-legend">인증 정보 (Authentication)</span>
                      <div className="person-prop-grid">
                        <label className="person-prop-row">
                          <span className="person-prop-label">User Name:</span>
                          <div className="person-prop-field-wrap">
                            <input
                              className={`person-prop-input mono${userDirty ? ' is-dirty' : ''}${!canEditLimited ? ' is-locked' : ''}`}
                              readOnly={!canEditLimited}
                              value={propertyModal.userName}
                              onChange={(e) => {
                                if (!canEditLimited) return;
                                setPropertyModal((prev) => (prev ? { ...prev, userName: e.target.value } : null));
                              }}
                              placeholder="User Name"
                            />
                            {userDirty && (
                              <span className="person-prop-diff mono">
                                변경 전: {propertyModal.originalUserName || '(없음)'}
                              </span>
                            )}
                          </div>
                        </label>
                      </div>
                    </div>

                    <div className="person-prop-fieldset">
                      <span className="person-prop-legend">Agent 설정</span>
                      <div className="person-prop-agent-bar">
                        <label
                          className="person-prop-readonly-check"
                          title="Agent 여부는 생성 시 결정되며 기존 계정에서 변경할 수 없습니다."
                        >
                          <input type="checkbox" checked={propertyModal.isAgent} disabled readOnly />
                          <span>Is Agent</span>
                          <span style={{ fontSize: 11, fontWeight: 500, opacity: 0.78 }}>(변경 불가)</span>
                        </label>

                        {propertyModal.isAgent ? (
                          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <span
                                className={`person-login-badge ${propertyModal.agentLogin ? 'has-login' : 'is-empty'}${loginDirty ? ' is-dirty-field' : ''}`}
                              >
                                <Headphones size={11} />
                                {propertyModal.agentLogin || (loginDirty ? '해제 예정' : '미지정')}
                              </span>
                              {canEditStructural && (
                                <>
                                  <button
                                    type="button"
                                    className="btn xs oxe"
                                    onClick={() => {
                                      const baseRow =
                                        existingList.find((r) => r._rowKey === propertyModal.rowKey) ||
                                        existingList.find((r) => r._origUserName === propertyModal.originalUserName);
                                      const draftRow: EditablePersonRow = baseRow
                                        ? {
                                            ...baseRow,
                                            employeeId: propertyModal.employeeId,
                                            userName: propertyModal.userName,
                                            firstName: propertyModal.firstName,
                                            lastName: propertyModal.lastName,
                                            agentLogin: propertyModal.agentLogin,
                                          }
                                        : {
                                            employeeId: propertyModal.employeeId,
                                            userName: propertyModal.userName,
                                            firstName: propertyModal.firstName,
                                            lastName: propertyModal.lastName,
                                            isAgent: propertyModal.isAgent,
                                            agentLogin: propertyModal.agentLogin,
                                            agentLogins: propertyModal.agentLogin ? [propertyModal.agentLogin] : [],
                                            _rowKey: propertyModal.rowKey,
                                            _origUserName: propertyModal.originalUserName,
                                            _origFirstName: propertyModal.origFirstName,
                                            _origLastName: propertyModal.origLastName,
                                            _origEmployeeId: propertyModal.originalEmployeeId,
                                            _origAgentLogin: propertyModal.origAgentLogin,
                                          };
                                      openLookupLoginPickerPopup([draftRow], true);
                                    }}
                                  >
                                    <Grid size={11} /> {propertyModal.agentLogin ? '변경' : 'Login 선택'}
                                  </button>
                                  {propertyModal.agentLogin && (
                                    <button
                                      type="button"
                                      className="btn xs danger"
                                      onClick={() =>
                                        setPropertyModal((prev) => (prev ? { ...prev, agentLogin: '' } : null))
                                      }
                                    >
                                      해제
                                    </button>
                                  )}
                                </>
                              )}
                            </div>
                            {loginDirty && (
                              <span className="person-prop-diff mono">
                                변경 전: {propertyModal.origAgentLogin || '미지정'}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span style={{ fontSize: 12, color: 'var(--muted)' }}>
                            비상담원 계정 (Agent Login 미사용)
                          </span>
                        )}
                      </div>
                    </div>
                  </>
                )}

                {/* Collapsible AP Account Extra Info Section */}
                {canViewAp && propertyModal.apDraft && apContext && (
                  <div className={`ap-prop-accordion${propertyModal.apExpanded ? ' is-open' : ''}`}>
                    <button
                      type="button"
                      className="ap-prop-accordion-head"
                      onClick={() =>
                        setPropertyModal((prev) => (prev ? { ...prev, apExpanded: !prev.apExpanded } : null))
                      }
                      aria-expanded={propertyModal.apExpanded}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', minWidth: 0 }}>
                        <Shield size={14} style={{ color: 'var(--ap-fg, #6d28d9)' }} />
                        <span style={{ fontWeight: 700, fontSize: 12.5 }}>
                          AP 계정 추가 정보 ({propertyModal.apId})
                        </span>
                        {propertyModalApDirty && (
                          <span className="pill warn" style={{ fontSize: 10, padding: '1px 6px' }}>
                            AP변경
                          </span>
                        )}
                        {!propertyModal.apExpanded && apSummaryText && (
                          <span style={{ fontSize: 11.5, color: 'var(--muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {apSummaryText}
                          </span>
                        )}
                      </div>
                      <span className="btn xs" style={{ pointerEvents: 'none' }}>
                        {propertyModal.apExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                        {propertyModal.apExpanded ? '접기' : '펼치기'}
                      </span>
                    </button>

                    {propertyModal.apExpanded && (
                      <div style={{ paddingTop: 8 }}>
                        <ApAccountPanel
                          draft={propertyModal.apDraft}
                          orig={propertyModal.apOrig || undefined}
                          apContext={apContext}
                          canEdit={canEditStructural}
                          linkedPerson={
                            isApOnly
                              ? null
                              : {
                                  employeeId: propertyModal.employeeId,
                                  userName: propertyModal.userName,
                                  isAgent: propertyModal.isAgent,
                                  agentLogin: propertyModal.agentLogin,
                                }
                          }
                          busy={apSaveBusy || manageBusy}
                          pwResetBusy={apPwResetBusy}
                          onChange={(nextDraft) =>
                            setPropertyModal((prev) => (prev ? { ...prev, apDraft: nextDraft } : null))
                          }
                          onResetRow={() =>
                            setPropertyModal((prev) =>
                              prev && prev.apOrig
                                ? {
                                    ...prev,
                                    apDraft: {
                                      ...prev.apOrig,
                                      agentSkill: [...prev.apOrig.agentSkill],
                                      miniDashboardViewList: [...prev.apOrig.miniDashboardViewList],
                                      callNumber: [...prev.apOrig.callNumber],
                                      tenantCdList: [...prev.apOrig.tenantCdList],
                                      brandCdList: [...prev.apOrig.brandCdList],
                                    },
                                  }
                                : prev
                            )
                          }
                          onRequestResetPassword={(agentId, agentNm) => setApPwResetTarget({ agentId, agentNm })}
                        />
                      </div>
                    )}
                  </div>
                )}

                {canEditInModal && !propertyModalValidation.ok && (
                  <div className="prov-error-banner" style={{ marginTop: 8 }}>
                    <span>{propertyModalValidation.message}</span>
                  </div>
                )}
              </div>

              <div className="modal-footer">
                <div style={{ fontSize: 11.5, color: propertyModalDirty && canEditInModal ? 'var(--warn-fg, #b45309)' : 'var(--muted)' }}>
                  {!canEditInModal
                    ? !isApOnly && tempStatus?.pendingRequest
                      ? '임시 수정 권한 승인 대기 중'
                      : isApOnly
                        ? '확인 전용 (편집 권한 필요)'
                        : '확인 전용 (First / User Name 임시 수정 요청 가능)'
                    : propertyModalDirty
                      ? isApOnly
                        ? "확인 시 미리보기에 반영 · 상단 'AP 저장'으로 적용"
                        : "확인 시 미리보기에 반영 · 상단 'Person 저장' / 'AP 저장'으로 적용"
                      : !isApOnly && hasTempGrant
                        ? 'First Name · User Name만 수정 가능 (임시 권한)'
                        : '변경 사항 없음'}
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  {!canEditInModal ? (
                    <>
                      {!isApOnly && !tempStatus?.pendingRequest && (
                        <button
                          type="button"
                          className="btn sm oxe"
                          onClick={() => {
                            setPropertyModal(null);
                            setTempReqReason('');
                            setTempReqModalOpen(true);
                          }}
                        >
                          <KeyRound size={12} /> 수정 임시 권한 요청
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn sm"
                        onClick={() => setPropertyModal(null)}
                      >
                        닫기
                      </button>
                    </>
                  ) : (
                    <>
                      {propertyModalDirty && (
                        <button
                          type="button"
                          className="btn sm"
                          onClick={handleResetPropertyModal}
                          title="원본 서버 값으로 복원"
                        >
                          <RotateCcw size={12} /> 원래대로
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn sm primary"
                        disabled={!propertyModalValidation.ok}
                        onClick={handleConfirmPropertyModal}
                      >
                        확인
                      </button>
                      <button
                        type="button"
                        className="btn sm"
                        onClick={() => setPropertyModal(null)}
                      >
                        취소
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {loginPickerContext && (
        <div className="modal-backdrop sub" onClick={() => setLoginPickerContext(null)}>
          <div className="modal-card" style={{ width: 820 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Grid size={15} style={{ color: 'var(--oxe)' }} />
                <span style={{ fontWeight: 700 }}>
                  {loginPickerContext.mode === 'editRows'
                    ? `Agent Login 분배 · 변경 · 삭제 (${loginPickerContext.centerName})`
                    : `Agent Login 선택 · 분배 (${regCustomerName})`}
                </span>
                {loginPickerContext.mode === 'distribute' ? (
                  <span className="pill ok">
                    선택 {pickedLogins.length} / 배정 대상 {agentRows.length}명
                  </span>
                ) : focusedTargetKey ? (
                  <span className="pill oxe">
                    개별 수정: {loginPickerContext.targets.find((t) => t.rowKey === focusedTargetKey)?.label}
                  </span>
                ) : (
                  <span className="pill ok">
                    일괄 분배:{' '}
                    {loginPickerContext.targets.filter((t) => (draftRowLogins[t.rowKey] || '').trim()).length} /{' '}
                    {loginPickerContext.targets.length}명
                  </span>
                )}
              </div>
              <button type="button" className="btn xs" onClick={() => setLoginPickerContext(null)}>
                닫기
              </button>
            </div>

            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {/* Target Persons Strip for Lookup Edit Mode */}
              {loginPickerContext.mode === 'editRows' && (
                <div className="person-target-strip">
                  {loginPickerContext.targets.length > 1 && (
                    <button
                      type="button"
                      className={`person-target-chip ${focusedTargetKey === null ? 'is-active' : ''}`}
                      onClick={() => switchEditFocus(null)}
                    >
                      전체 일괄 ({loginPickerContext.targets.length}명)
                    </button>
                  )}
                  {loginPickerContext.targets.map((t) => {
                    const assignedVal = (draftRowLogins[t.rowKey] || '').trim();
                    const active = focusedTargetKey === t.rowKey;
                    return (
                      <button
                        key={t.rowKey}
                        type="button"
                        className={`person-target-chip ${active ? 'is-active' : ''}`}
                        onClick={() => switchEditFocus(t.rowKey)}
                        title={`클릭하여 ${t.label}만 개별 수정`}
                      >
                        <span>{t.label}</span>
                        <span className="mono" style={{ fontSize: 11, opacity: active ? 0.95 : 0.72 }}>
                          [{assignedVal || '해제/미지정'}]
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Toolbar */}
              <div className="prov-param-strip">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span className="pill neutral">전체 {loginPool.length}</span>
                  <span className="pill ok">사용 가능 {availablePoolItems.length}</span>
                  <PillSwitch
                    checked={showUsedInGallery}
                    label="사용 중 포함 보기"
                    onChange={setShowUsedInGallery}
                  />
                </div>

                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {loginPickerContext.mode === 'editRows' ? (
                    <>
                      <button
                        type="button"
                        className="btn sm danger"
                        disabled={loginPoolBusy}
                        onClick={handleClearOrDeleteTargetLogins}
                      >
                        <Trash2 size={13} />{' '}
                        {focusedTargetKey
                          ? '이 Person Login 삭제'
                          : `선택 ${loginPickerContext.targets.length}명 Login 전체 삭제`}
                      </button>
                      {focusedTargetKey === null && (
                        <button
                          type="button"
                          className="btn sm oxe"
                          disabled={loginPoolBusy || availablePoolItems.length === 0}
                          onClick={handleGalleryAutoDistribute}
                        >
                          <Sparkles size={13} /> 일괄 자동 분배
                        </button>
                      )}
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="btn xs"
                        disabled={loginPoolBusy || pickedLogins.length === 0}
                        onClick={() => setPickedLogins([])}
                      >
                        전체 해제
                      </button>
                      <button
                        type="button"
                        className="btn sm oxe"
                        disabled={loginPoolBusy || availablePoolItems.length === 0}
                        onClick={handleGalleryAutoDistribute}
                      >
                        <Sparkles size={13} /> 자동 분배
                      </button>
                    </>
                  )}
                </div>
              </div>

              {loginPoolBusy ? (
                <div style={{ padding: 40, textAlign: 'center', color: 'var(--muted)' }}>
                  <Loader2 size={18} className="spin" style={{ verticalAlign: 'middle', marginRight: 8 }} />
                  Config Server에서 사용 가능 Login ID 조회 중...
                </div>
              ) : loginPoolError ? (
                <div className="prov-error-banner">
                  <strong>Login Pool 조회 오류:</strong> {loginPoolError}
                </div>
              ) : visibleGalleryLogins.length === 0 ? (
                <div style={{ padding: 36, textAlign: 'center', color: 'var(--muted)' }}>
                  현재 선택 가능한 Agent Login ID가 없습니다.
                </div>
              ) : (
                <div className="person-login-gallery">
                  {visibleGalleryLogins.map((item) => {
                    const selectable = isTileSelectable(item);
                    const isEditSingle = loginPickerContext.mode === 'editRows' && focusedTargetKey !== null;
                    const singleVal = isEditSingle && focusedTargetKey ? (draftRowLogins[focusedTargetKey] || '').trim() : '';
                    const orderIdx =
                      loginPickerContext.mode === 'distribute'
                        ? pickedLogins.indexOf(item.loginId)
                        : isEditSingle
                        ? singleVal === item.loginId
                          ? 0
                          : -1
                        : loginPickerContext.targets.findIndex((t) => (draftRowLogins[t.rowKey] || '').trim() === item.loginId);
                    const picked = orderIdx >= 0;

                    const isOrigOwn =
                      loginPickerContext.mode === 'editRows' && editTargetsOrigSet.has(item.loginId);
                    const isLocallyClaimed =
                      loginPickerContext.mode === 'editRows' && locallyClaimedOutsideTargets.has(item.loginId);
                    const otherDraftOwner =
                      isEditSingle && focusedTargetKey ? draftOwnerByLogin.get(item.loginId) : undefined;
                    const focusedLabel =
                      isEditSingle && focusedTargetKey
                        ? loginPickerContext.targets.find((t) => t.rowKey === focusedTargetKey)?.label
                        : undefined;

                    const mappedEmp =
                      !isEditSingle && picked
                        ? loginPickerContext.mode === 'distribute'
                          ? agentRows[orderIdx]?.employeeId
                          : loginPickerContext.targets[orderIdx]?.label
                        : undefined;

                    return (
                      <button
                        key={item.loginId}
                        type="button"
                        disabled={!selectable}
                        className={`person-login-tile ${picked ? 'is-picked' : ''}`}
                        onPointerDown={(e) => handleGalleryPointerDown(e, item)}
                        onPointerEnter={() => handleGalleryPointerEnter(item)}
                        onClick={(e) => {
                          if (e.detail === 0 && selectable) {
                            applyGalleryTileAction(item.loginId, picked ? 'deselect' : 'select');
                          }
                        }}
                        title={
                          selectable
                            ? isEditSingle
                              ? '클릭하여 해당 Login ID 선택/해제'
                              : '클릭 또는 드래그하여 순서대로 분배 토글'
                            : isLocallyClaimed
                            ? '다른 미선택 행에 배정됨'
                            : otherDraftOwner && otherDraftOwner !== focusedLabel
                            ? `현재 ${otherDraftOwner}에 배정됨`
                            : `사용 중: ${item.usedBy}`
                        }
                      >
                        <span className="person-gallery-badge">
                          {picked ? (
                            isEditSingle ? (
                              <Check size={12} strokeWidth={3} />
                            ) : (
                              orderIdx + 1
                            )
                          ) : (
                            ''
                          )}
                        </span>
                        <span className="person-login-code">{item.loginId}</span>
                        <span className="person-tile-map">
                          {isLocallyClaimed
                            ? '다른 행 임시배정'
                            : otherDraftOwner && otherDraftOwner !== focusedLabel
                            ? `배정됨: ${otherDraftOwner}`
                            : !selectable
                            ? `사용중: ${item.usedBy}`
                            : picked
                            ? isEditSingle
                              ? '선택됨'
                              : `→ ${mappedEmp || `${orderIdx + 1}번`}`
                            : isOrigOwn
                            ? '기존 연결 (해제됨)'
                            : '사용 가능'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="modal-footer">
              <span />
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="btn sm" onClick={() => setLoginPickerContext(null)}>
                  취소
                </button>
                <button
                  type="button"
                  className="btn sm primary"
                  disabled={loginPoolBusy}
                  onClick={handleApplyLoginDistribution}
                >
                  {loginPickerContext.mode === 'editRows'
                    ? loginPickerContext.applyToProperty
                      ? '선택 적용'
                      : `적용하기 (${loginPickerContext.targets.length}명)`
                    : `분배 완료 · 미리보기로 (${pickedLogins.length}건)`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL 4: Existing Person & AP Delete Confirm ('삭제한다') ==================== */}
      {deleteModalOpen && (
        <div className="modal-backdrop" onClick={() => setDeleteModalOpen(false)}>
          <div className="modal-card" style={{ width: 510, maxWidth: 'calc(100vw - 32px)' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--err-fg)' }}>
                <AlertTriangle size={17} />
                <span style={{ fontWeight: 700 }}>선택한 계정 삭제 확인</span>
              </div>
              <button type="button" className="btn xs" onClick={() => setDeleteModalOpen(false)}>
                취소
              </button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="prov-error-banner">
                <strong>삭제 대상 · 순서:</strong>
                {selectedExistingRows.length > 0 && (
                  <>
                    <span>1) 선택된 Genesys Person의 Agent Login 먼저 해제 (저장)</span>
                    <span>2) Genesys Person 오브젝트 삭제 ({selectedExistingRows.length}명)</span>
                  </>
                )}
                {selectedApOnlyIds.length > 0 && (
                  <span>· AP 전용 계정 영구 삭제 ({selectedApOnlyIds.length}명)</span>
                )}
              </div>
              {selectedLinkedApIds.length > 0 && apContext?.supported && (
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '8px 10px',
                    borderRadius: 8,
                    border: '1px solid var(--border)',
                    background: 'var(--surface-alt)',
                    fontSize: 12.5,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={deleteIncludeAp}
                    onChange={(e) => setDeleteIncludeAp(e.target.checked)}
                  />
                  <span>연결된 AP 사용자 계정도 함께 삭제 ({selectedLinkedApIds.length}명)</span>
                </label>
              )}
              <div className="console-box" style={{ maxHeight: 120, fontSize: 11.5 }}>
                {selectedUnifiedRows
                  .map((r) => {
                    if (r.kind === 'ap_only') return `[AP전용] ${r.apId} (${r.apDraft?.agentNm || ''})`;
                    const p = r.person!;
                    const login = p._origAgentLogin || p.agentLogin;
                    const apTag = r.apId && deleteIncludeAp ? ` + AP:${r.apId}` : '';
                    return login ? `${p.employeeId} (${p.userName}, Login: ${login}${apTag})` : `${p.employeeId} (${p.userName}${apTag})`;
                  })
                  .join(', ')}
              </div>
              <div>
                <label className="field-label" style={{ color: 'var(--err-fg)' }}>
                  확인을 위해 아래 입력창에 <strong>삭제한다</strong> 를 입력하세요.
                </label>
                <input
                  className="input"
                  value={deleteConfirmText}
                  onChange={(e) => setDeleteConfirmText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && deleteConfirmText.trim() === '삭제한다') {
                      handleConfirmDeleteExisting();
                    }
                  }}
                  placeholder="삭제한다"
                  autoFocus
                />
              </div>
            </div>
            <div className="modal-footer">
              <span />
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="btn sm" onClick={() => setDeleteModalOpen(false)}>
                  취소
                </button>
                <button
                  type="button"
                  className="btn sm danger"
                  disabled={deleteConfirmText.trim() !== '삭제한다'}
                  onClick={handleConfirmDeleteExisting}
                >
                  <Trash2 size={12} /> 삭제 실행
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL 6: AP Multi-Select Batch Edit (Center / Team / Role) ==================== */}
      <ApBatchEditModal
        open={apBatchModalOpen}
        selectedCount={selectedApIds.length}
        centers={apContext?.centers || []}
        orgs={apContext?.orgs || []}
        roles={apContext?.roles || []}
        capabilities={apContext?.capabilities}
        footerNote="적용 후 상단 'AP 저장' 버튼을 눌러 AP 서버에 반영하세요."
        onApply={handleApplyApBatchPatch}
        onClose={() => setApBatchModalOpen(false)}
      />

      {/* ==================== MODAL 7: AP Password Reset Confirm ==================== */}
      {apPwResetTarget && (
        <div className="modal-backdrop sub" onClick={() => !apPwResetBusy && setApPwResetTarget(null)}>
          <div className="modal-card" style={{ width: 430, maxWidth: 'calc(100vw - 32px)' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--warn-fg, #b45309)' }}>
                <KeyRound size={16} />
                <span style={{ fontWeight: 700, fontSize: 13.5 }}>AP 비밀번호 초기화 확인</span>
              </div>
              <button type="button" className="btn xs" disabled={apPwResetBusy} onClick={() => setApPwResetTarget(null)}>
                <X size={12} /> 닫기
              </button>
            </div>
            <div className="modal-body" style={{ fontSize: 13, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div>
                <strong>{apPwResetTarget.agentNm || apPwResetTarget.agentId}</strong>{' '}
                (<span className="mono">{apPwResetTarget.agentId}</span>) 계정의 AP 로그인 비밀번호를 초기화하시겠습니까?
              </div>
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                이 작업은 저장 대기 없이 즉시 AP 서버의 <span className="mono">PATCH /api/agents/{apPwResetTarget.agentId}/reset-password</span> API를 호출합니다.
              </div>
            </div>
            <div className="modal-footer">
              <span />
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="btn sm" disabled={apPwResetBusy} onClick={() => setApPwResetTarget(null)}>
                  취소
                </button>
                <button type="button" className="btn sm danger" disabled={apPwResetBusy} onClick={handleExecuteResetApPassword}>
                  {apPwResetBusy ? <Loader2 size={12} className="spin" /> : <KeyRound size={12} />}
                  비밀번호 초기화 실행
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL 5: Temporary Person Edit Permission Request ==================== */}
      {tempReqModalOpen && (
        <div className="modal-backdrop" onClick={() => !tempReqBusy && setTempReqModalOpen(false)}>
          <div className="modal-card" style={{ width: 480 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <KeyRound size={16} style={{ color: 'var(--oxe)' }} />
                <span style={{ fontWeight: 700, fontSize: 13.5 }}>Person 수정 임시 권한 요청</span>
              </div>
              <button
                type="button"
                className="btn xs"
                disabled={tempReqBusy}
                onClick={() => setTempReqModalOpen(false)}
              >
                <X size={12} /> 닫기
              </button>
            </div>
            <form onSubmit={handleSubmitTempRequest}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div
                  style={{
                    padding: '9px 11px',
                    borderRadius: 8,
                    background: 'var(--surface-alt)',
                    border: '1px solid var(--border)',
                    fontSize: 12,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                  }}
                >
                  <div>
                    <strong>대상 센터:</strong> {customerName}
                  </div>
                  <div>
                    <strong>허용 수정 항목:</strong>{' '}
                    <span className="pill ok" style={{ fontSize: 11 }}>First Name · User Name</span>{' '}
                    <span style={{ color: 'var(--muted)', fontSize: 11.5 }}>(그 외 항목 수정 및 등록/삭제 불가)</span>
                  </div>
                </div>

                <div>
                  <label className="field-label">희망 사용 시간 (관리자가 최종 승인 시간 결정)</label>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {(tempStatus?.durationPresets?.length ? tempStatus.durationPresets : [10, 30, 120]).map((mins) => (
                      <button
                        key={mins}
                        type="button"
                        className={`btn sm ${tempReqMinutes === mins ? 'primary' : ''}`}
                        onClick={() => setTempReqMinutes(mins)}
                      >
                        <Clock size={12} /> {formatPresetDuration(mins)}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="field-label">요청 사유 *</label>
                  <textarea
                    className="textarea"
                    rows={3}
                    value={tempReqReason}
                    onChange={(e) => setTempReqReason(e.target.value)}
                    placeholder="예: 신규 입사자 이름 오타(First Name, User Name) 정정 필요"
                    autoFocus
                  />
                </div>
              </div>
              <div className="modal-footer">
                <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                  시스템 관리자 승인 즉시 활성화됩니다.
                </span>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className="btn sm"
                    disabled={tempReqBusy}
                    onClick={() => setTempReqModalOpen(false)}
                  >
                    취소
                  </button>
                  <button
                    type="submit"
                    className="btn sm primary"
                    disabled={tempReqBusy || !tempReqReason.trim()}
                  >
                    {tempReqBusy ? <Loader2 size={12} className="spin" /> : <Send size={12} />}
                    권한 요청 보내기
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
