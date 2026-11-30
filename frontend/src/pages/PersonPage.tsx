import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Building2,
  Check,
  CheckCircle2,
  Edit3,
  Grid,
  GripVertical,
  Loader2,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import {
  CustomerDto,
  PersonBatchPayloadItem,
  PersonCheckSummary,
  PersonCreateSummary,
  PersonLoginPoolItem,
  PersonManageItem,
} from '../types/portal';

interface Props {
  customers: CustomerDto[];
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

export const PersonPage: React.FC<Props> = ({ customers }) => {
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
  const [custSearch, setCustSearch] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [listBusy, setListBusy] = useState(false);
  const [listFolderPath, setListFolderPath] = useState('');
  const [listError, setListError] = useState('');
  const [existingList, setExistingList] = useState<EditablePersonRow[]>([]);
  const [selectedRowKeys, setSelectedRowKeys] = useState<Record<string, boolean>>({});
  const [manageFilter, setManageFilter] = useState('');
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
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
    };
  }, []);

  const filteredCustomers = useMemo(() => {
    const q = custSearch.trim().toLowerCase();
    return q
      ? allowedCustomers.filter(
          (c) => c.name.toLowerCase().includes(q) || (c.floor || '').toLowerCase().includes(q)
        )
      : allowedCustomers;
  }, [allowedCustomers, custSearch]);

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

  type PersonSortKey = 'employeeId' | 'userName' | 'firstName' | 'lastName' | 'isAgent' | 'agentLogin';
  const [sortKey, setSortKey] = useState<PersonSortKey | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const handleToggleSort = (key: PersonSortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  useEffect(() => {
    setSortKey(null);
    setSortDir('asc');
  }, [customerName]);

  const filteredExisting = useMemo(() => {
    const q = manageFilter.trim().toLowerCase();
    const base = !q
      ? existingList
      : existingList.filter(
          (p) =>
            p.userName.toLowerCase().includes(q) ||
            p.employeeId.toLowerCase().includes(q) ||
            p.firstName.toLowerCase().includes(q) ||
            p.lastName.toLowerCase().includes(q) ||
            p.agentLogin.toLowerCase().includes(q)
        );
    if (!sortKey) return base;
    const dir = sortDir === 'asc' ? 1 : -1;
    return [...base].sort((a, b) => {
      if (sortKey === 'isAgent') {
        const diff = (Number(b.isAgent) - Number(a.isAgent)) * dir;
        if (diff !== 0) return diff;
      } else {
        const av = (a[sortKey] || '').trim();
        const bv = (b[sortKey] || '').trim();
        if (!av && bv) return 1;
        if (av && !bv) return -1;
        if (av && bv) {
          const cmp = av.localeCompare(bv, 'ko', { numeric: true, sensitivity: 'base' }) * dir;
          if (cmp !== 0) return cmp;
        }
      }
      return (a.employeeId || '').localeCompare(b.employeeId || '', 'ko', {
        numeric: true,
        sensitivity: 'base',
      });
    });
  }, [existingList, manageFilter, sortKey, sortDir]);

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

  const selectedExistingRows = useMemo(
    () => existingList.filter((p) => selectedRowKeys[p._rowKey]),
    [existingList, selectedRowKeys]
  );

  const selectedExistingAgentRows = useMemo(
    () => selectedExistingRows.filter((p) => p.isAgent),
    [selectedExistingRows]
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

  // Auto-select single center
  useEffect(() => {
    if (!customerName && allowedCustomers.length === 1) {
      setCustomerName(allowedCustomers[0].name);
    }
  }, [allowedCustomers, customerName]);

  const loadPersons = async (cname: string) => {
    if (!cname) {
      setExistingList([]);
      setListFolderPath('');
      setListError('');
      setSelectedRowKeys({});
      return;
    }
    setListBusy(true);
    setListError('');
    try {
      const res = await api.listPersons(cname);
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
      setListFolderPath(res.folderPath || '');
      setSelectedRowKeys({});
    } catch (e: any) {
      setExistingList([]);
      setListError(e.message || 'Person 목록을 불러오지 못했습니다.');
    } finally {
      setListBusy(false);
    }
  };

  const dirtyCount = useMemo(
    () => existingList.filter((p) => isExistingRowDirty(p)).length,
    [existingList]
  );

  const updateExistingRow = (rowKey: string, patch: Partial<EditablePersonRow>) => {
    const cur = existingList.find((x) => x._rowKey === rowKey);
    if (!cur) return;
    const updated = { ...cur, ...patch };
    const dirty = isExistingRowDirty(updated);
    setExistingList((list) => list.map((x) => (x._rowKey === rowKey ? updated : x)));
    setSelectedRowKeys((prev) => {
      const next = { ...prev };
      if (dirty) next[rowKey] = true;
      else delete next[rowKey];
      return next;
    });
  };

  useEffect(() => {
    if (customerName) {
      loadPersons(customerName);
    } else {
      setExistingList([]);
      setListFolderPath('');
      setListError('');
    }
  }, [customerName]);

  const handleUpdateExisting = async () => {
    if (!customerName || selectedExistingRows.length === 0) return;
    setManageBusy(true);
    try {
      const payload = selectedExistingRows.map((p) => ({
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
      }));
      const res = await api.updatePersons(customerName, payload);
      notify(
        `Person 수정 완료 (${res.updatedItems.length}건${res.failed.length > 0 ? `, 실패 ${res.failed.length}건` : ''})`,
        res.failed.length === 0 ? 'ok' : 'warn'
      );
      await loadPersons(customerName);
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setManageBusy(false);
    }
  };

  const handleConfirmDeleteExisting = async () => {
    if (!customerName || selectedExistingRows.length === 0 || deleteConfirmText.trim() !== '삭제한다') return;
    setDeleteModalOpen(false);
    setManageBusy(true);
    try {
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
      if (deleteTargets.length === 0) {
        await loadPersons(customerName);
        return;
      }

      const payload = deleteTargets.map((p) => ({
        originalUserName: p._origUserName,
        originalEmployeeId: p._origEmployeeId,
        userName: p._origUserName,
        employeeId: p._origEmployeeId,
      }));
      const res = await api.deletePersons(customerName, payload);
      notify(
        unlinkedCount > 0
          ? `1단계 Login 해제(${unlinkedCount}명) → 2단계 Person 삭제(${res.deletedItems.length}명) 완료${
              res.failed.length > 0 ? ` · 실패 ${res.failed.length}건` : ''
            }`
          : `Person 삭제 완료 (${res.deletedItems.length}건${res.failed.length > 0 ? `, 실패 ${res.failed.length}건` : ''})`,
        res.failed.length === 0 && unlinkFailedUsers.size === 0 ? 'ok' : 'warn'
      );
      await loadPersons(customerName);
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setManageBusy(false);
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

  // Open Agent Login Gallery Picker popup for Lookup Table single or multi-selected rows
  const openLookupLoginPickerPopup = async (rows: EditablePersonRow[]) => {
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
          ? `Agent Login ${changedCount}명 변경 반영 대기 (상단 '선택 수정 반영' 클릭 시 Config 저장)`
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
      setCustomerName(createdCenter);
      loadPersons(createdCenter);
    }
  };

  // Manual Name sub-popup derived preview
  const namePopupList = useMemo(() => parseManualNameList(nameDraft), [nameDraft]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      {/* Top Sub-Header: Default View = Person 조회 + '+ Person 등록' */}
      <div className="sub-header">
        <div className="block-title-group">
          <span className="block-accent" />
          <span className="block-title">Person 조회</span>

          {selectedCustomer && (
            <>
              <select
                className="select sm"
                style={{ width: 220 }}
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                disabled={allowedCustomers.length <= 1}
              >
                {allowedCustomers.length !== 1 && (
                  <option value="">-- 센터 선택 ({allowedCustomers.length}개) --</option>
                )}
                {allowedCustomers.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name} {c.floor ? `(${c.floor})` : ''}
                  </option>
                ))}
              </select>
              {listFolderPath && (
                <span className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>
                  {listFolderPath}
                </span>
              )}
            </>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button type="button" className="btn sm primary" onClick={openCreateModal}>
            <UserPlus size={14} /> + Person 등록
          </button>
        </div>
      </div>

      {/* Main Content Area = Person 조회 */}
      <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: 14 }}>
        {!selectedCustomer ? (
          <div className="card" style={{ maxWidth: 880, margin: '18px auto', padding: 20 }}>
            <div className="block-header" style={{ marginBottom: 12 }}>
              <div className="block-title-group">
                <Users size={16} style={{ color: 'var(--primary)' }} />
                <span className="block-title">조회할 센터를 선택하세요</span>
              </div>
              <span className="block-subtitle">{allowedCustomers.length}개 센터</span>
            </div>

            <div style={{ position: 'relative', marginBottom: 14 }}>
              <Search size={14} style={{ position: 'absolute', left: 11, top: 9, color: 'var(--muted)' }} />
              <input
                className="input"
                style={{ paddingLeft: 32 }}
                value={custSearch}
                onChange={(e) => setCustSearch(e.target.value)}
                placeholder="센터명 또는 층/위치 검색..."
                autoFocus
              />
            </div>

            {filteredCustomers.length === 0 ? (
              <div style={{ padding: 28, textAlign: 'center', color: 'var(--muted)', fontSize: 12.5 }}>
                일치하는 센터가 없습니다.
              </div>
            ) : (
              <div className="ag-center-picker-grid">
                {filteredCustomers.map((c) => (
                  <button
                    key={c.name}
                    type="button"
                    className="ag-center-pick-btn"
                    onClick={() => setCustomerName(c.name)}
                  >
                    <span className="ag-center-pick-name">{c.name}</span>
                    {c.floor && <span className="ag-center-pick-floor">{c.floor}</span>}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, height: '100%' }}>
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
                <div style={{ position: 'relative' }}>
                  <Search size={13} style={{ position: 'absolute', left: 9, top: 8, color: 'var(--muted)' }} />
                  <input
                    className="input sm"
                    style={{ width: 240, paddingLeft: 28 }}
                    value={manageFilter}
                    onChange={(e) => setManageFilter(e.target.value)}
                    placeholder="Employee ID / 이름 / Login 검색..."
                  />
                </div>
                <button
                  type="button"
                  className="btn sm"
                  disabled={listBusy || manageBusy}
                  onClick={() => loadPersons(customerName)}
                >
                  <RefreshCw size={12} className={listBusy ? 'spin' : ''} /> 새로고침
                </button>
                <span className="pill neutral">
                  {filteredExisting.length === existingList.length
                    ? `총 ${existingList.length}명`
                    : `${filteredExisting.length} / ${existingList.length}명`}
                </span>
                {dirtyCount > 0 && <span className="pill warn">변경 {dirtyCount}명</span>}
              </div>

              {selectedExistingRows.length > 0 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span className="pill ok">{selectedExistingRows.length}명 선택</span>
                  {selectedExistingAgentRows.length > 0 && (
                    <button
                      type="button"
                      className="btn sm oxe"
                      disabled={manageBusy}
                      onClick={() => openLookupLoginPickerPopup(selectedExistingAgentRows)}
                    >
                      <Grid size={12} /> Agent Login 분배·수정 ({selectedExistingAgentRows.length})
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn sm primary"
                    disabled={manageBusy}
                    onClick={handleUpdateExisting}
                  >
                    <Save size={12} /> 선택 수정 반영
                  </button>
                  <button
                    type="button"
                    className="btn sm danger"
                    disabled={manageBusy}
                    onClick={() => {
                      setDeleteConfirmText('');
                      setDeleteModalOpen(true);
                    }}
                  >
                    <Trash2 size={12} /> 선택 삭제
                  </button>
                </div>
              )}
            </div>

            {listError && (
              <div className="prov-error-banner">
                <strong>조회 오류:</strong> {listError}
              </div>
            )}

            {/* Existing Persons Table */}
            <div className="table-wrap" style={{ flex: 1, background: 'var(--surface)' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th style={{ width: 38, textAlign: 'center' }}>
                      <input
                        type="checkbox"
                        checked={
                          filteredExisting.length > 0 &&
                          filteredExisting.every((p) => Boolean(selectedRowKeys[p._rowKey]))
                        }
                        onChange={(e) => {
                          const checked = e.target.checked;
                          const next = { ...selectedRowKeys };
                          filteredExisting.forEach((p) => {
                            if (checked) next[p._rowKey] = true;
                            else delete next[p._rowKey];
                          });
                          setSelectedRowKeys(next);
                        }}
                      />
                    </th>
                    {renderSortTh('Employee ID', 'employeeId')}
                    {renderSortTh('User Name', 'userName')}
                    {renderSortTh('First Name', 'firstName')}
                    {renderSortTh('Last Name', 'lastName')}
                    {renderSortTh('Agent', 'isAgent', { width: 78, textAlign: 'center' })}
                    {renderSortTh('Agent Login (클릭하여 변경·삭제)', 'agentLogin')}
                  </tr>
                </thead>
                <tbody>
                  {listBusy ? (
                    <tr>
                      <td colSpan={7} style={{ textAlign: 'center', padding: 36, color: 'var(--muted)' }}>
                        <Loader2 size={16} className="spin" style={{ verticalAlign: 'middle', marginRight: 6 }} />
                        Config Server에서 Person 목록 조회 중...
                      </td>
                    </tr>
                  ) : filteredExisting.length === 0 ? (
                    <tr>
                      <td colSpan={7} style={{ textAlign: 'center', padding: 36, color: 'var(--muted)' }}>
                        조회된 Person이 없습니다. 우측 상단 <strong>+ Person 등록</strong>으로 추가할 수 있습니다.
                      </td>
                    </tr>
                  ) : (
                    filteredExisting.map((p, rowIdx) => {
                      const isSelected = Boolean(selectedRowKeys[p._rowKey]);
                      const empDirty = p.employeeId !== p._origEmployeeId;
                      const userDirty = p.userName !== p._origUserName;
                      const firstDirty = p.firstName !== p._origFirstName;
                      const lastDirty = p.lastName !== p._origLastName;
                      const loginDirty = p.agentLogin !== p._origAgentLogin;
                      const rowCount = filteredExisting.length;
                      return (
                        <tr
                          key={p._rowKey}
                          className={isSelected ? 'is-selected-row' : undefined}
                          onPointerDown={(e) => {
                            if (e.button !== 0) return;
                            const target = e.target as HTMLElement;
                            if (target.closest('input, button, select, textarea')) return;
                            e.preventDefault();
                            const nextState = !isSelected;
                            rowDragRef.current = nextState ? 'select' : 'deselect';
                            setRowChecked(p._rowKey, nextState);
                          }}
                          onPointerEnter={() => {
                            if (rowDragRef.current === null) return;
                            setRowChecked(p._rowKey, rowDragRef.current === 'select');
                          }}
                        >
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
                          <td className={empDirty ? 'is-dirty-cell' : undefined}>
                            <input
                              data-grid-id="lookup"
                              data-grid-row={rowIdx}
                              data-grid-col={0}
                              className="input sm mono"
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
                              className="input sm"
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
                              className="input sm"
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
                              className="input sm"
                              value={p.lastName}
                              onChange={(e) => updateExistingRow(p._rowKey, { lastName: e.target.value })}
                              onKeyDown={(e) => handleGridCellKeyDown(e, 'lookup', rowIdx, 3, rowCount, 5)}
                            />
                          </td>
                          <td style={{ textAlign: 'center', cursor: 'pointer', userSelect: 'none' }}>
                            <span className={`pill ${p.isAgent ? 'ok' : 'neutral'}`} title="행 선택 또는 드래그 선택 가능">
                              {p.isAgent ? 'Agent' : '일반'}
                            </span>
                          </td>
                          <td className={loginDirty ? 'is-dirty-cell' : undefined}>
                            {p.isAgent ? (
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
                              <span style={{ color: 'var(--muted)', fontSize: 11.5 }}>비상담원</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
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
                        label="Person General 생성"
                        onChange={setDoGeneral}
                      />
                      <PillSwitch
                        checked={doAgentLogin}
                        disabled={createBusy || Boolean(createResult)}
                        label="AgentLogin 연결"
                        onChange={setDoAgentLogin}
                      />
                    </div>
                  </div>

                  {/* Validation / Duplicate Check Status Banner */}
                  {!createResult && (
                    previewCheckBusy ? (
                      <div className="prov-param-strip">
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          <Loader2 size={14} className="spin" /> Config Server 중복 및 미리보기 오류 검사 중...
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
                        <span>Person General 생성 또는 AgentLogin 연결 중 하나 이상을 켜주세요.</span>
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
                  {doAgentLogin && agentRows.length > 0 && !createResult && (
                    <div style={{ fontSize: 11.5, color: 'var(--muted)', display: 'flex', alignItems: 'center', gap: 5 }}>
                      <GripVertical size={12} />
                      <span>배정된 Agent Login 배지를 다른 상담원 행으로 드래그하면 서로 위치가 교체됩니다.</span>
                    </div>
                  )}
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
                          {createResult.failed.length}건 ({createResult.elapsedSeconds}초)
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
                  ? `대상 폴더: Persons > ${allowedCustomers.find((c) => c.name === regCustomerName)?.floor || ''} > ${regCustomerName}`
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
              <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                {loginPickerContext.mode === 'editRows'
                  ? focusedTargetKey
                    ? '타일을 눌러 변경하거나 상단 Person 칩으로 전체/다른 대상을 전환할 수 있습니다.'
                    : "타일을 클릭·드래그해 순서대로 분배하거나 '일괄 자동 분배' / '전체 삭제'를 사용하세요."
                  : "타일을 클릭·드래그로 쭉 선택/해제하거나 '자동 분배' 버튼으로 일괄 배정하세요."}
              </span>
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
                    ? `적용하기 (${loginPickerContext.targets.length}명)`
                    : `분배 완료 · 미리보기로 (${pickedLogins.length}건)`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL 4: Existing Person Delete Confirm ('삭제한다') ==================== */}
      {deleteModalOpen && (
        <div className="modal-backdrop" onClick={() => setDeleteModalOpen(false)}>
          <div className="modal-card" style={{ width: 480 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--err-fg)' }}>
                <AlertTriangle size={17} />
                <span style={{ fontWeight: 700 }}>선택한 Person 삭제 확인</span>
              </div>
              <button type="button" className="btn xs" onClick={() => setDeleteModalOpen(false)}>
                취소
              </button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="prov-error-banner">
                <strong>삭제 순서:</strong>
                <span>1) 선택된 Person에 연결된 Agent Login 먼저 해제 (저장)</span>
                <span>2) 이후 Person 오브젝트 삭제 ({selectedExistingRows.length}명)</span>
              </div>
              <div className="console-box" style={{ maxHeight: 120, fontSize: 11.5 }}>
                {selectedExistingRows
                  .map((p) => {
                    const login = p._origAgentLogin || p.agentLogin;
                    return login ? `${p.employeeId} (${p.userName}, Login: ${login})` : `${p.employeeId} (${p.userName})`;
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
    </div>
  );
};
