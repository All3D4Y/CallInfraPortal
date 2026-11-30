import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  Edit3,
  FolderCog,
  Loader2,
  Play,
  RotateCcw,
  Search,
  Server,
  Settings,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import {
  BatchActionItemResult,
  BatchCheckResponse,
  CmFindResultItem,
  CustomerDto,
  NumberErrorSpan,
  OxeCheckItemDto,
  OxeCheckResponse,
  OxeExecuteResponse,
  OxeSshStatusResponse,
  OxeUnifiedTokenDto,
} from '../types/portal';

export interface ProvisionPrefill {
  customerName?: string;
  dnSpec?: string;
  ctiSpec?: string;
  entityNo?: string;
  agentPg?: string;
  nonce: number;
}

interface Props {
  customers: CustomerDto[];
  prefill?: ProvisionPrefill | null;
  canWrite?: boolean;
  isVisible?: boolean;
  onOpenInfraSettings?: () => void;
}

type FlowMode = 'input' | 'lookup' | 'create' | 'delete';

interface UnifiedParseClientResult {
  ok: boolean;
  dnRaw: string;
  ctiRaw: string;
  dnList: string[];
  ctiList: string[];
  tokens: OxeUnifiedTokenDto[];
  errors: string[];
  errorSpans: NumberErrorSpan[];
}

function classifyDigitError(tok: string): string | null {
  if (tok.length !== 5) {
    return `자릿수 오류: '${tok}' (${tok.length}자리 — 내선 3XXXX 또는 CTI 7XXXX 5자리여야 합니다)`;
  }
  if (tok[0] !== '3' && tok[0] !== '7') {
    return `번호 대역 오류: '${tok}' (3으로 시작하면 내선, 7로 시작하면 CTI ID로 인식됩니다)`;
  }
  return null;
}

function parseUnifiedClient(raw: string): UnifiedParseClientResult {
  const dnList: string[] = [];
  const ctiList: string[] = [];
  const tokens: OxeUnifiedTokenDto[] = [];
  const errors: string[] = [];
  const errorSpans: NumberErrorSpan[] = [];

  if (!raw || !raw.trim()) {
    return { ok: false, dnRaw: '', ctiRaw: '', dnList, ctiList, tokens, errors, errorSpans };
  }

  const seenDn = new Set<string>();
  const seenCti = new Set<string>();
  const tokenRe = /[^,\r\n\s\t]+/g;
  const digitsRe = /^\d+$/;
  const tildeRe = /^(\d+)~(\d+)$/;

  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(raw)) !== null) {
    const tok = m[0];
    const start = m.index;
    const len = tok.length;

    if (tok.includes('~')) {
      const rm = tildeRe.exec(tok);
      if (!rm) {
        const msg = `범위 문법 오류: '${tok}' ('시작~끝' 형식의 5자리 숫자여야 합니다. 예: 31001~31005)`;
        errors.push(msg);
        errorSpans.push({ start, length: len, token: tok, message: msg });
        continue;
      }
      const sStr = rm[1];
      const eStr = rm[2];
      const errS = classifyDigitError(sStr);
      const errE = classifyDigitError(eStr);
      if (errS) {
        errors.push(errS);
        errorSpans.push({ start, length: sStr.length, token: sStr, message: errS });
      }
      if (errE) {
        errors.push(errE);
        errorSpans.push({ start: start + sStr.length + 1, length: eStr.length, token: eStr, message: errE });
      }
      if (errS || errE) continue;

      if (sStr[0] !== eStr[0]) {
        const msg = `범위 유형 불일치: '${tok}' (내선 3XXXX와 CTI 7XXXX는 함께 범위로 묶을 수 없습니다)`;
        errors.push(msg);
        errorSpans.push({ start, length: len, token: tok, message: msg });
        continue;
      }

      const sNum = parseInt(sStr, 10);
      const eNum = parseInt(eStr, 10);
      if (eNum < sNum) {
        const msg = `범위 역전 오류: '${tok}' (끝 번호가 시작 번호보다 작습니다)`;
        errors.push(msg);
        errorSpans.push({ start, length: len, token: tok, message: msg });
        continue;
      }
      if (eNum - sNum + 1 > 500) {
        const msg = `단일 범위 과다: '${tok}' (최대 500건 제한)`;
        errors.push(msg);
        errorSpans.push({ start, length: len, token: tok, message: msg });
        continue;
      }

      const isDn = sStr[0] === '3';
      for (let n = sNum; n <= eNum; n++) {
        const val = String(n);
        if (isDn) {
          if (!seenDn.has(val)) {
            seenDn.add(val);
            dnList.push(val);
            tokens.push({ number: val, kind: 'DN' });
          }
        } else {
          if (!seenCti.has(val)) {
            seenCti.add(val);
            ctiList.push(val);
            tokens.push({ number: val, kind: 'CTI' });
          }
        }
      }
    } else if (tok.includes('-')) {
      const msg = `범위 구분자 오류: '${tok}' ('-' 대신 '~'를 사용하세요. 예: 31001~31005)`;
      errors.push(msg);
      errorSpans.push({ start, length: len, token: tok, message: msg });
    } else if (digitsRe.test(tok)) {
      const err = classifyDigitError(tok);
      if (err) {
        errors.push(err);
        errorSpans.push({ start, length: len, token: tok, message: err });
        continue;
      }
      if (tok[0] === '3') {
        if (!seenDn.has(tok)) {
          seenDn.add(tok);
          dnList.push(tok);
          tokens.push({ number: tok, kind: 'DN' });
        }
      } else {
        if (!seenCti.has(tok)) {
          seenCti.add(tok);
          ctiList.push(tok);
          tokens.push({ number: tok, kind: 'CTI' });
        }
      }
    } else {
      const msg = `형식 오류: '${tok}' (숫자, 공백, 줄바꿈, 쉼표(,) 및 범위 '~'만 사용하세요)`;
      errors.push(msg);
      errorSpans.push({ start, length: len, token: tok, message: msg });
    }
  }

  return {
    ok: errors.length === 0 && (dnList.length > 0 || ctiList.length > 0),
    dnRaw: dnList.join(' '),
    ctiRaw: ctiList.join(' '),
    dnList,
    ctiList,
    tokens,
    errors,
    errorSpans,
  };
}

function summarizeNumbers(nums: string[], limit = 16): string {
  if (nums.length <= limit) return nums.join(', ');
  return `${nums.slice(0, limit).join(', ')} 외 ${nums.length - limit}건`;
}

interface ObjectTileItem {
  key: 'dn' | 'place' | 'login' | 'acd';
  checked: boolean;
  disabled?: boolean;
  label: string;
  subLabel?: string;
  onChange: (next: boolean) => void;
}

const ConfigObjectGallery: React.FC<{ items: ObjectTileItem[] }> = ({ items }) => {
  const dragTargetRef = useRef<boolean | null>(null);

  useEffect(() => {
    const clearDrag = () => {
      dragTargetRef.current = null;
    };
    window.addEventListener('pointerup', clearDrag);
    window.addEventListener('pointercancel', clearDrag);
    return () => {
      window.removeEventListener('pointerup', clearDrag);
      window.removeEventListener('pointercancel', clearDrag);
    };
  }, []);

  return (
    <div className="prov-object-gallery">
      {items.map((item) => {
        const picked = item.checked && !item.disabled;
        return (
          <button
            key={item.key}
            type="button"
            role="switch"
            aria-checked={picked}
            disabled={item.disabled}
            className={`prov-object-tile ${picked ? 'is-picked' : ''}`}
            onPointerDown={(e) => {
              if (e.button !== 0 || item.disabled) return;
              e.preventDefault();
              const next = !item.checked;
              dragTargetRef.current = next;
              item.onChange(next);
            }}
            onPointerEnter={() => {
              if (dragTargetRef.current === null || item.disabled) return;
              if (item.checked !== dragTargetRef.current) {
                item.onChange(dragTargetRef.current);
              }
            }}
            onClick={(e) => {
              if (e.detail === 0 && !item.disabled) {
                item.onChange(!item.checked);
              }
            }}
          >
            <span className="person-gallery-badge">
              {picked ? <Check size={12} strokeWidth={3} /> : null}
            </span>
            <span style={{ fontWeight: 700, fontSize: 13 }}>{item.label}</span>
            <span className="person-tile-map mono">{item.subLabel || (picked ? '선택됨' : '미선택')}</span>
          </button>
        );
      })}
    </div>
  );
};

export const ProvisionPage: React.FC<Props> = ({
  customers,
  prefill,
  canWrite = true,
  isVisible = true,
  onOpenInfraSettings,
}) => {
  const { user } = useAuth();
  const { notify } = useToast();

  // Center scope restriction
  const allowedCustomers = useMemo(() => {
    if (user?.restrictToAssigned && user.role !== 'ADMIN') {
      const allowed = new Set((user.assignedCustomers || []).map((c) => c.trim().toLowerCase()));
      return customers.filter((c) => allowed.has(c.name.trim().toLowerCase()));
    }
    return customers;
  }, [customers, user]);

  // Step 1: Center
  const [custSearch, setCustSearch] = useState('');
  const [selectedCustomerName, setSelectedCustomerName] = useState('');
  const [showCenterPaths, setShowCenterPaths] = useState(false);

  // OXE SSH live config status
  const [sshStatus, setSshStatus] = useState<OxeSshStatusResponse | null>(null);

  // Step 2: Unified Number Input
  const [unifiedRaw, setUnifiedRaw] = useState('');
  const parsed = useMemo(() => parseUnifiedClient(unifiedRaw), [unifiedRaw]);

  // OXE Params (auto-populated from center preset & infrastructure defaults)
  const [presetIdx, setPresetIdx] = useState<string>('');
  const [entityNo, setEntityNo] = useState('');
  const [agentPg, setAgentPg] = useState('');
  const [profExt, setProfExt] = useState('31090');
  const [profLogin, setProfLogin] = useState('71090');
  const [nodeNumber, setNodeNumber] = useState('1');
  const [editOxeParams, setEditOxeParams] = useState(false);

  // Step 3: Workflow State
  const [flow, setFlow] = useState<FlowMode>('input');
  const [busy, setBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState('');

  // Lookup state
  const [pbxCheckRes, setPbxCheckRes] = useState<OxeCheckResponse | null>(null);
  const [cmCheckRes, setCmCheckRes] = useState<BatchCheckResponse | null>(null);
  const [cmCheckError, setCmCheckError] = useState('');

  // Create flow state
  const [dupModalConflicts, setDupModalConflicts] = useState<{
    pbx: OxeCheckItemDto[];
    cm: CmFindResultItem[];
  } | null>(null);
  const [pbxDoneSummary, setPbxDoneSummary] = useState<string | null>(null);
  const [pbxExecRes, setPbxExecRes] = useState<OxeExecuteResponse | null>(null);
  const [manualOxeScript, setManualOxeScript] = useState('');

  // Config toggles (Create & Delete)
  const [doAgentDn, setDoAgentDn] = useState(true);
  const [doPlace, setDoPlace] = useState(true);
  const [doAgentLogin, setDoAgentLogin] = useState(true);
  const [doAcdPosition, setDoAcdPosition] = useState(true);
  const [cmDoneSummary, setCmDoneSummary] = useState<string | null>(null);
  const [cmActionResults, setCmActionResults] = useState<BatchActionItemResult[]>([]);

  // Lookup-derived scoped execution state (partial create/delete)
  interface ScopedCreatePlan {
    pbxDnList: string[];
    pbxCtiList: string[];
    skipPbx: boolean;
    dnAgentDnList: string[];
    dnPlaceList: string[];
    ctiLoginList: string[];
    ctiAcdList: string[];
  }
  interface ScopedDeletePlan {
    pbxDnList: string[];
    pbxCtiList: string[];
    skipPbx: boolean;
    cmDnList: string[];
    cmCtiList: string[];
    hasAgentDn: boolean;
    hasPlace: boolean;
    hasAgentLogin: boolean;
    hasAcdPosition: boolean;
  }
  const [scopedCreatePlan, setScopedCreatePlan] = useState<ScopedCreatePlan | null>(null);
  const [scopedDeletePlan, setScopedDeletePlan] = useState<ScopedDeletePlan | null>(null);
  const [lookupPartialModal, setLookupPartialModal] = useState<{
    kind: 'create' | 'delete';
    existingLines: string[];
    targetLines: string[];
    pbxUnknownNote?: string;
    createPlan?: ScopedCreatePlan;
    deletePlan?: ScopedDeletePlan;
  } | null>(null);

  // Delete flow state
  const [deleteReady, setDeleteReady] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [delCmDoneSummary, setDelCmDoneSummary] = useState<string | null>(null);
  const [delPbxDoneSummary, setDelPbxDoneSummary] = useState<string | null>(null);
  const [manualDeleteScript, setManualDeleteScript] = useState('');

  const pendingPrefillRef = useRef<ProvisionPrefill | null>(null);

  const filteredCustomers = useMemo(() => {
    const q = custSearch.trim().toLowerCase();
    if (!q) return allowedCustomers;
    return allowedCustomers.filter(
      (c) => c.name.toLowerCase().includes(q) || (c.floor || '').toLowerCase().includes(q)
    );
  }, [allowedCustomers, custSearch]);

  const selectedCustomer = useMemo(
    () => allowedCustomers.find((c) => c.name === selectedCustomerName) || null,
    [allowedCustomers, selectedCustomerName]
  );

  const sshReady = Boolean(sshStatus?.sshEnabled && sshStatus?.sshConfigured);

  // Refresh SSH status whenever tab opens
  const refreshSshStatus = () => {
    api
      .getOxeSshStatus()
      .then((s) => {
        setSshStatus(s);
        if (s.defaultNode > 0) setNodeNumber((prev) => (prev === '1' ? String(s.defaultNode) : prev));
        if (s.profExt) setProfExt((prev) => (prev === '31090' ? s.profExt : prev));
        if (s.profLogin) setProfLogin((prev) => (prev === '71090' ? s.profLogin : prev));
      })
      .catch(() => {});
  };

  useEffect(() => {
    if (isVisible) refreshSshStatus();
  }, [isVisible]);

  // Auto-select single allowed center
  useEffect(() => {
    if (!selectedCustomerName && allowedCustomers.length === 1) {
      setSelectedCustomerName(allowedCustomers[0].name);
    }
  }, [allowedCustomers, selectedCustomerName]);

  const resetWorkflowState = () => {
    setFlow('input');
    setBusy(false);
    setBusyLabel('');
    setPbxCheckRes(null);
    setCmCheckRes(null);
    setCmCheckError('');
    setDupModalConflicts(null);
    setPbxDoneSummary(null);
    setPbxExecRes(null);
    setManualOxeScript('');
    setCmDoneSummary(null);
    setCmActionResults([]);
    setDeleteReady(false);
    setDeleteConfirmOpen(false);
    setDeleteConfirmText('');
    setDelCmDoneSummary(null);
    setDelPbxDoneSummary(null);
    setManualDeleteScript('');
    setEditOxeParams(false);
    setScopedCreatePlan(null);
    setScopedDeletePlan(null);
    setLookupPartialModal(null);
    setDoAgentDn(parsed.dnList.length > 0);
    setDoPlace(parsed.dnList.length > 0);
    setDoAgentLogin(parsed.ctiList.length > 0);
    setDoAcdPosition(parsed.ctiList.length > 0);
  };

  const handleReturnToCenterPicker = () => {
    setUnifiedRaw('');
    resetWorkflowState();
    setCustSearch('');
    if (allowedCustomers.length !== 1) {
      setSelectedCustomerName('');
    }
  };

  // Apply DialPlan prefill cleanly into unified input
  useEffect(() => {
    if (!prefill) return;
    pendingPrefillRef.current = prefill;
    if (prefill.customerName) setSelectedCustomerName(prefill.customerName);
    const merged = [prefill.dnSpec?.trim(), prefill.ctiSpec?.trim()].filter(Boolean).join('\n');
    if (merged) setUnifiedRaw(merged);
    if (prefill.entityNo !== undefined) setEntityNo(prefill.entityNo);
    if (prefill.agentPg !== undefined) setAgentPg(prefill.agentPg);
    resetWorkflowState();
  }, [prefill]);

  // Sync preset & reset flow when center changes
  useEffect(() => {
    resetWorkflowState();
    setShowCenterPaths(false);
    if (!selectedCustomer) {
      setPresetIdx('');
      return;
    }

    const pf = pendingPrefillRef.current;
    pendingPrefillRef.current = null;

    if (selectedCustomer.oxePresets && selectedCustomer.oxePresets.length > 0) {
      setPresetIdx('0');
      const p = selectedCustomer.oxePresets[0];
      setEntityNo(pf?.entityNo !== undefined ? pf.entityNo : p.entityNo || '');
      setAgentPg(pf?.agentPg !== undefined ? pf.agentPg : p.agentPg || '');
      if (p.sampleExt) setProfExt(p.sampleExt);
      if (p.sampleLoginId) setProfLogin(p.sampleLoginId);
    } else {
      setPresetIdx('');
      setEntityNo(pf?.entityNo !== undefined ? pf.entityNo : '');
      setAgentPg(pf?.agentPg !== undefined ? pf.agentPg : '');
    }
  }, [selectedCustomer]);

  // Keep Config toggle switches aligned to present DN / CTI numbers
  useEffect(() => {
    setDoAgentDn(parsed.dnList.length > 0);
    setDoPlace(parsed.dnList.length > 0);
    setDoAgentLogin(parsed.ctiList.length > 0);
    setDoAcdPosition(parsed.ctiList.length > 0);
  }, [parsed.dnList.length, parsed.ctiList.length]);

  const applyPreset = (idxStr: string) => {
    setPresetIdx(idxStr);
    const idx = parseInt(idxStr, 10);
    const p = selectedCustomer?.oxePresets?.[idx];
    if (!p) return;
    setEntityNo(p.entityNo || '');
    setAgentPg(p.agentPg || '');
    if (p.sampleExt) setProfExt(p.sampleExt);
    if (p.sampleLoginId) setProfLogin(p.sampleLoginId);
  };

  // Run simultaneous PBX + Config check
  const runSimultaneousCheck = async (): Promise<{
    pbx: OxeCheckResponse | null;
    cm: BatchCheckResponse | null;
    cmErr: string;
  }> => {
    const custName = selectedCustomer?.name || '';
    const hasDn = parsed.dnList.length > 0;
    const hasCti = parsed.ctiList.length > 0;

    const [pbxSettled, cmSettled] = await Promise.allSettled([
      api.checkOxePbx({
        unifiedRaw,
        nodeNumber: parseInt(nodeNumber, 10) || 1,
      }),
      api.checkBatch({
        customerName: custName,
        dnSpec: parsed.dnRaw,
        ctiSpec: parsed.ctiRaw,
        doAgentDn: hasDn,
        doPlace: hasDn,
        doAgentLogin: hasCti,
        doAcdPosition: hasCti,
        skipDuplicateCheck: true,
      }),
    ]);

    const pbx =
      pbxSettled.status === 'fulfilled'
        ? pbxSettled.value
        : ({
            ok: false,
            sshEnabled: Boolean(sshStatus?.sshEnabled),
            sshConfigured: Boolean(sshStatus?.sshConfigured),
            host: '',
            nodeLabel: '',
            elapsedSeconds: 0,
            dnList: parsed.dnList,
            ctiList: parsed.ctiList,
            items: [],
            error: pbxSettled.reason?.message || 'PBX 조회 오류',
            rawOutput: '',
          } as OxeCheckResponse);

    const cm = cmSettled.status === 'fulfilled' ? cmSettled.value : null;
    const cmErr = cmSettled.status === 'rejected' ? cmSettled.reason?.message || 'Config 조회 오류' : '';

    setPbxCheckRes(pbx);
    setCmCheckRes(cm);
    setCmCheckError(cmErr);
    return { pbx, cm, cmErr };
  };

  // ==================== Button 1: 조회하기 ====================
  const handleStartLookup = async () => {
    if (!selectedCustomer || !parsed.ok) return;
    resetWorkflowState();
    setFlow('lookup');
    setBusy(true);
    setBusyLabel('PBX 및 Genesys Config 동시 조회 중...');
    try {
      const u = await api.validateOxeUnified(unifiedRaw);
      if (!u.ok) {
        notify(u.errors[0] || '입력 번호 문법 오류를 확인하세요.', 'err');
        setFlow('input');
        return;
      }
      await runSimultaneousCheck();
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setBusy(false);
      setBusyLabel('');
    }
  };

  // ==================== Button 2: 생성하기 ====================
  const handleStartCreate = async () => {
    if (!selectedCustomer || !parsed.ok || !canWrite) return;
    resetWorkflowState();
    setFlow('create');
    setBusy(true);
    setBusyLabel('PBX · Config 중복 검사 실행 중...');

    try {
      const u = await api.validateOxeUnified(unifiedRaw);
      if (!u.ok) {
        notify(u.errors[0] || '입력 번호 문법 오류를 확인하세요.', 'err');
        setFlow('input');
        return;
      }

      const { pbx, cm, cmErr } = await runSimultaneousCheck();
      if (cmErr) {
        notify(`Config 중복 검사 오류: ${cmErr}`, 'err');
        return;
      }

      const pbxConflicts = (pbx?.ok ? pbx.items : []).filter((it) => it.exists);
      const cmConflicts = (cm?.findResults || []).filter((fr) => fr.count > 0);

      if (pbxConflicts.length > 0 || cmConflicts.length > 0) {
        setDupModalConflicts({ pbx: pbxConflicts, cm: cmConflicts });
      } else {
        if (pbx && !pbx.ok && (!pbx.sshEnabled || !pbx.sshConfigured)) {
          notify('Config 중복 없음 확인 완료 (PBX는 SSH 미연동으로 조회 생략)', 'info');
        } else {
          notify('중복 없음 확인 완료 — PBX 생성 단계로 진행합니다.', 'ok');
        }
      }
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setBusy(false);
      setBusyLabel('');
    }
  };

  const handleExecutePbxCreate = async () => {
    if (!selectedCustomer || !parsed.ok || !canWrite) return;

    const targetPbxDn = scopedCreatePlan ? scopedCreatePlan.pbxDnList : parsed.dnList;
    const targetPbxCti = scopedCreatePlan ? scopedCreatePlan.pbxCtiList : parsed.ctiList;
    const targetUnified = [...targetPbxDn, ...targetPbxCti].join(' ');

    if (targetPbxCti.length > 0 && (!entityNo.trim() || !agentPg.trim())) {
      setEditOxeParams(true);
      notify('CTI(7XXXX) 생성을 위해 Entity NO와 Agent PG를 입력하세요.', 'warn');
      return;
    }

    setBusy(true);
    setBusyLabel('PBX (OXE) 생성 스크립트 자동 전송 중...');
    try {
      const res = await api.executeOxePbx({
        mode: 'create',
        customerName: selectedCustomer.name,
        unifiedRaw: targetUnified,
        dnRaw: targetPbxDn.join(' '),
        ctiRaw: targetPbxCti.join(' '),
        entityNo: entityNo.trim(),
        agentPg: agentPg.trim(),
        profileExt: profExt.trim(),
        profileLogin: profLogin.trim(),
        nodeNumber: parseInt(nodeNumber, 10) || 1,
      });

      setPbxExecRes(res);
      if (res.ok) {
        const parts: string[] = [];
        if (res.dnList.length > 0) parts.push(`내선 ${res.dnList.length}건`);
        if (res.ctiList.length > 0) parts.push(`CTI ${res.ctiList.length}건`);
        setPbxDoneSummary(`${parts.join(' · ')} (${res.nodeLabel || 'OXE SSH'})`);
        if (
          scopedCreatePlan &&
          scopedCreatePlan.dnAgentDnList.length === 0 &&
          scopedCreatePlan.dnPlaceList.length === 0 &&
          scopedCreatePlan.ctiLoginList.length === 0 &&
          scopedCreatePlan.ctiAcdList.length === 0
        ) {
          setCmDoneSummary('기존 Config 사용 — 추가 생성 없음 (건너뜀)');
        }
        notify(res.message || 'PBX 생성 완료', 'ok');
      } else {
        if (res.executionMode === 'MANUAL_COPY' && res.script) {
          setManualOxeScript(res.script);
        }
        notify(res.message || 'PBX 생성 실패', 'err');
      }
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setBusy(false);
      setBusyLabel('');
    }
  };

  const handleManualCopyAndAdvancePbx = async () => {
    if (!selectedCustomer || !parsed.ok) return;
    const targetPbxDn = scopedCreatePlan ? scopedCreatePlan.pbxDnList : parsed.dnList;
    const targetPbxCti = scopedCreatePlan ? scopedCreatePlan.pbxCtiList : parsed.ctiList;
    if (targetPbxCti.length > 0 && (!entityNo.trim() || !agentPg.trim())) {
      setEditOxeParams(true);
      notify('CTI(7XXXX) 생성을 위해 Entity NO와 Agent PG를 입력하세요.', 'warn');
      return;
    }
    try {
      const res = await api.generateOxe(
        {
          mode: 'create',
          customerName: selectedCustomer.name,
          dnRaw: targetPbxDn.join(' '),
          ctiRaw: targetPbxCti.join(' '),
          entityNo: entityNo.trim(),
          agentPg: agentPg.trim(),
          profileExt: profExt.trim(),
          profileLogin: profLogin.trim(),
          nodeNumber: parseInt(nodeNumber, 10) || 1,
          deliveryMode: 'COPY',
        },
        true
      );
      if (!res.ok) {
        notify(res.errors[0] || '스크립트 생성 실패', 'err');
        return;
      }
      setManualOxeScript(res.script);
      await navigator.clipboard.writeText(res.script).catch(() => {});
      const parts: string[] = [];
      if (res.dnList.length > 0) parts.push(`내선 ${res.dnList.length}건`);
      if (res.ctiList.length > 0) parts.push(`CTI ${res.ctiList.length}건`);
      setPbxDoneSummary(`${parts.join(' · ')} (스크립트 복사 완료)`);
      if (
        scopedCreatePlan &&
        scopedCreatePlan.dnAgentDnList.length === 0 &&
        scopedCreatePlan.dnPlaceList.length === 0 &&
        scopedCreatePlan.ctiLoginList.length === 0 &&
        scopedCreatePlan.ctiAcdList.length === 0
      ) {
        setCmDoneSummary('기존 Config 사용 — 추가 생성 없음 (건너뜀)');
      } else {
        notify('PBX 생성 스크립트를 클립보드에 복사했습니다. 터미널 반영 후 아래 Config 생성을 진행하세요.', 'info');
      }
    } catch (e: any) {
      notify(e.message, 'err');
    }
  };

  const handleExecuteCmCreate = async () => {
    if (!selectedCustomer || !parsed.ok || !canWrite) return;
    const activeAgentDnList = scopedCreatePlan ? scopedCreatePlan.dnAgentDnList : parsed.dnList;
    const activePlaceList = scopedCreatePlan ? scopedCreatePlan.dnPlaceList : parsed.dnList;
    const activeLoginList = scopedCreatePlan ? scopedCreatePlan.ctiLoginList : parsed.ctiList;
    const activeAcdList = scopedCreatePlan ? scopedCreatePlan.ctiAcdList : parsed.ctiList;

    const targetDn = doAgentDn ? activeAgentDnList : [];
    const targetPlace = doPlace ? activePlaceList : [];
    const targetLogin = doAgentLogin ? activeLoginList : [];
    const targetAcd = doAcdPosition ? activeAcdList : [];

    if (targetDn.length === 0 && targetPlace.length === 0 && targetLogin.length === 0 && targetAcd.length === 0) {
      notify('생성할 Config 항목(내선/Place/Login/ACD)을 하나 이상 켜주세요.', 'warn');
      return;
    }

    setBusy(true);
    setBusyLabel('Genesys Config 객체 생성 중...');
    try {
      type CreateBatchPayload = Parameters<typeof api.createBatch>[0];
      const batches: CreateBatchPayload[] = [];
      if (!scopedCreatePlan) {
        batches.push({
          customerName: selectedCustomer.name,
          dnSpec: parsed.dnRaw,
          ctiSpec: parsed.ctiRaw,
          doAgentDn: targetDn.length > 0,
          doPlace: targetPlace.length > 0,
          doAgentLogin: targetLogin.length > 0,
          doAcdPosition: targetAcd.length > 0,
          skipDuplicateCheck: false,
        });
      } else {
        const placeSet = new Set(targetPlace);
        const dnSet = new Set(targetDn);
        const dnBoth = targetDn.filter((n) => placeSet.has(n));
        const dnOnly = targetDn.filter((n) => !placeSet.has(n));
        const placeOnly = targetPlace.filter((n) => !dnSet.has(n));

        const acdSet = new Set(targetAcd);
        const loginSet = new Set(targetLogin);
        const ctiBoth = targetLogin.filter((n) => acdSet.has(n));
        const loginOnly = targetLogin.filter((n) => !acdSet.has(n));
        const acdOnly = targetAcd.filter((n) => !loginSet.has(n));

        if (dnBoth.length > 0 || ctiBoth.length > 0) {
          batches.push({
            customerName: selectedCustomer.name,
            dnSpec: dnBoth.join(' '),
            ctiSpec: ctiBoth.join(' '),
            doAgentDn: dnBoth.length > 0,
            doPlace: dnBoth.length > 0,
            doAgentLogin: ctiBoth.length > 0,
            doAcdPosition: ctiBoth.length > 0,
            skipDuplicateCheck: false,
          });
        }
        if (dnOnly.length > 0 || loginOnly.length > 0) {
          batches.push({
            customerName: selectedCustomer.name,
            dnSpec: dnOnly.join(' '),
            ctiSpec: loginOnly.join(' '),
            doAgentDn: dnOnly.length > 0,
            doPlace: false,
            doAgentLogin: loginOnly.length > 0,
            doAcdPosition: false,
            skipDuplicateCheck: false,
          });
        }
        if (placeOnly.length > 0 || acdOnly.length > 0) {
          batches.push({
            customerName: selectedCustomer.name,
            dnSpec: placeOnly.join(' '),
            ctiSpec: acdOnly.join(' '),
            doAgentDn: false,
            doPlace: placeOnly.length > 0,
            doAgentLogin: false,
            doAcdPosition: acdOnly.length > 0,
            skipDuplicateCheck: false,
          });
        }
      }

      const allResults: BatchActionItemResult[] = [];
      let totalCreated = 0;
      let totalFailed = 0;
      let totalElapsed = 0;
      let allOk = true;
      for (const b of batches) {
        const res = await api.createBatch(b);
        if (res.results) allResults.push(...res.results);
        totalCreated += res.createdCount || 0;
        totalFailed += res.failedCount || 0;
        totalElapsed += res.elapsedSeconds || 0;
        if (!res.ok) allOk = false;
      }

      setCmActionResults(allResults);
      if (allOk && totalFailed === 0) {
        setCmDoneSummary(`생성 ${totalCreated}건 (${totalElapsed.toFixed(2)}초)`);
        notify(`Genesys Config 생성 완료 (${totalCreated}건)`, 'ok');
      } else {
        notify(`Config 생성 중 일부 실패 (${totalFailed}건)`, 'err');
      }
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setBusy(false);
      setBusyLabel('');
    }
  };

  // ==================== Button 3: 삭제하기 ====================
  const handleStartDelete = async () => {
    if (!selectedCustomer || !parsed.ok || !canWrite) return;
    resetWorkflowState();
    setFlow('delete');
    setBusy(true);
    setBusyLabel('삭제할 Config 및 PBX 대상 조회 중...');

    try {
      const u = await api.validateOxeUnified(unifiedRaw);
      if (!u.ok) {
        notify(u.errors[0] || '입력 번호 문법 오류를 확인하세요.', 'err');
        setFlow('input');
        return;
      }

      const { cm, cmErr } = await runSimultaneousCheck();
      if (cmErr) {
        notify(`삭제 대상 조회 오류: ${cmErr}`, 'err');
        return;
      }
      if (cm) {
        const hitCats = new Set((cm.findResults || []).filter((r) => r.count > 0).map((r) => r.category));
        setDoAgentDn(parsed.dnList.length > 0 && hitCats.has('Agent DN'));
        setDoPlace(parsed.dnList.length > 0 && hitCats.has('Place'));
        setDoAgentLogin(parsed.ctiList.length > 0 && hitCats.has('Agent Login'));
        setDoAcdPosition(
          parsed.ctiList.length > 0 &&
            (hitCats.has('ACD Position (DN)') || hitCats.has('ACD Position'))
        );
      }
      setDeleteReady(true);
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setBusy(false);
      setBusyLabel('');
    }
  };

  const handleConfirmAndRunDelete = async () => {
    if (!selectedCustomer || !canWrite || deleteConfirmText.trim() !== '삭제한다') return;
    const delCmDnSpec = scopedDeletePlan ? scopedDeletePlan.cmDnList.join(' ') : parsed.dnRaw;
    const delCmCtiSpec = scopedDeletePlan ? scopedDeletePlan.cmCtiList.join(' ') : parsed.ctiRaw;
    const delPbxDnList = scopedDeletePlan ? scopedDeletePlan.pbxDnList : parsed.dnList;
    const delPbxCtiList = scopedDeletePlan ? scopedDeletePlan.pbxCtiList : parsed.ctiList;
    const skipPbxDelete = Boolean(scopedDeletePlan?.skipPbx);

    const anyCmSelected =
      ((scopedDeletePlan ? scopedDeletePlan.cmDnList.length > 0 : parsed.dnList.length > 0) &&
        (doAgentDn || doPlace)) ||
      ((scopedDeletePlan ? scopedDeletePlan.cmCtiList.length > 0 : parsed.ctiList.length > 0) &&
        (doAgentLogin || doAcdPosition));

    setDeleteConfirmOpen(false);
    setBusy(true);

    try {
      // 1) Delete Genesys Config 4 types FIRST
      if (anyCmSelected) {
        setBusyLabel('1/2 Genesys Config 4종 삭제 중...');
        const cmRes = await api.deleteBatch({
          customerName: selectedCustomer.name,
          dnSpec: delCmDnSpec,
          ctiSpec: delCmCtiSpec,
          doAgentDn: (scopedDeletePlan ? scopedDeletePlan.hasAgentDn : parsed.dnList.length > 0) && doAgentDn,
          doPlace: (scopedDeletePlan ? scopedDeletePlan.hasPlace : parsed.dnList.length > 0) && doPlace,
          doAgentLogin: (scopedDeletePlan ? scopedDeletePlan.hasAgentLogin : parsed.ctiList.length > 0) && doAgentLogin,
          doAcdPosition: (scopedDeletePlan ? scopedDeletePlan.hasAcdPosition : parsed.ctiList.length > 0) && doAcdPosition,
          skipDuplicateCheck: false,
        });
        setCmActionResults(cmRes.results || []);
        if (!cmRes.ok || cmRes.failedCount > 0) {
          notify(`Config 삭제 중 오류(${cmRes.failedCount}건)가 발생해 PBX 삭제를 중단했습니다.`, 'err');
          return;
        }
        setDelCmDoneSummary(`삭제 ${cmRes.deletedCount}건 · 건너뜀 ${cmRes.skippedCount}건 (${cmRes.elapsedSeconds}초)`);
      } else {
        setDelCmDoneSummary('선택 항목 없음 (건너뜀)');
      }

      // 2) Delete PBX SECOND
      if (skipPbxDelete) {
        setDelPbxDoneSummary('PBX 미존재 — 삭제 건너뜀');
        notify('조회된 Config 항목 삭제가 완료되었습니다 (PBX 미존재).', 'ok');
      } else {
        setBusyLabel('2/2 PBX (OXE) 삭제 실행 중...');
        const oxeRes = await api.executeOxePbx({
          mode: 'delete',
          customerName: selectedCustomer.name,
          unifiedRaw: [...delPbxDnList, ...delPbxCtiList].join(' '),
          dnRaw: delPbxDnList.join(' '),
          ctiRaw: delPbxCtiList.join(' '),
          nodeNumber: parseInt(nodeNumber, 10) || 1,
        });
        setPbxExecRes(oxeRes);

        if (oxeRes.ok) {
          const parts: string[] = [];
          if (oxeRes.dnList.length > 0) parts.push(`내선 ${oxeRes.dnList.length}건`);
          if (oxeRes.ctiList.length > 0) parts.push(`CTI ${oxeRes.ctiList.length}건`);
          setDelPbxDoneSummary(`${parts.join(' · ')} (${oxeRes.nodeLabel || 'OXE SSH'})`);
          notify('Config 및 PBX 삭제가 모두 완료되었습니다.', 'ok');
        } else if (oxeRes.executionMode === 'MANUAL_COPY' && oxeRes.script) {
          setManualDeleteScript(oxeRes.script);
          await navigator.clipboard.writeText(oxeRes.script).catch(() => {});
          setDelPbxDoneSummary('SSH 미연동 — 삭제 스크립트 복사 완료 (수동 실행 필요)');
          notify('Config 삭제 완료 · PBX 삭제 스크립트가 복사되었습니다.', 'warn');
        } else {
          notify(oxeRes.message || 'PBX 삭제 실패', 'err');
        }
      }
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setBusy(false);
      setBusyLabel('');
    }
  };

  // Unified row list for Lookup / Delete preview
  const unifiedLookupRows = useMemo(() => {
    const pbxByKey = new Map<string, OxeCheckItemDto>();
    if (pbxCheckRes?.items) {
      for (const it of pbxCheckRes.items) {
        pbxByKey.set(`${it.kind}|${it.number}`, it);
      }
    }
    const cmByKey = new Map<string, CmFindResultItem>();
    if (cmCheckRes?.findResults) {
      for (const fr of cmCheckRes.findResults) {
        cmByKey.set(`${fr.category}|${fr.name}`, fr);
      }
    }

    return parsed.tokens.map((t) => {
      const pbxItem = pbxByKey.get(`${t.kind === 'DN' ? 'E' : 'C'}|${t.number}`) || null;
      const cmPrimary =
        t.kind === 'DN'
          ? cmByKey.get(`Agent DN|${t.number}`) || null
          : cmByKey.get(`Agent Login|${t.number}`) || null;
      const cmSecondary =
        t.kind === 'DN'
          ? cmByKey.get(`Place|P${t.number}`) || null
          : cmByKey.get(`ACD Position (DN)|${t.number}`) ||
            cmByKey.get(`ACD Position|${t.number}`) ||
            null;
      return {
        number: t.number,
        kind: t.kind,
        pbxItem,
        cmPrimary,
        cmSecondary,
      };
    });
  }, [parsed.tokens, pbxCheckRes, cmCheckRes]);

  const lookupAnalysis = useMemo(() => {
    const pbxKnown = Boolean(pbxCheckRes?.ok);
    const cmReady = Boolean(cmCheckRes && !cmCheckError);

    const pbxExistingDn: string[] = [];
    const pbxMissingDn: string[] = [];
    const pbxExistingCti: string[] = [];
    const pbxMissingCti: string[] = [];

    const dnExistingAgentDn: string[] = [];
    const dnMissingAgentDn: string[] = [];
    const dnExistingPlace: string[] = [];
    const dnMissingPlace: string[] = [];

    const ctiExistingLogin: string[] = [];
    const ctiMissingLogin: string[] = [];
    const ctiExistingAcd: string[] = [];
    const ctiMissingAcd: string[] = [];

    for (const row of unifiedLookupRows) {
      const pbxExists = pbxKnown ? Boolean(row.pbxItem?.exists) : false;
      const cmPrim = Boolean(row.cmPrimary && row.cmPrimary.count > 0);
      const cmSec = Boolean(row.cmSecondary && row.cmSecondary.count > 0);

      if (row.kind === 'DN') {
        if (pbxKnown) {
          if (pbxExists) pbxExistingDn.push(row.number);
          else pbxMissingDn.push(row.number);
        } else {
          pbxMissingDn.push(row.number);
        }
        if (cmReady) {
          if (cmPrim) dnExistingAgentDn.push(row.number);
          else dnMissingAgentDn.push(row.number);
          if (cmSec) dnExistingPlace.push(row.number);
          else dnMissingPlace.push(row.number);
        }
      } else {
        if (pbxKnown) {
          if (pbxExists) pbxExistingCti.push(row.number);
          else pbxMissingCti.push(row.number);
        } else {
          pbxMissingCti.push(row.number);
        }
        if (cmReady) {
          if (cmPrim) ctiExistingLogin.push(row.number);
          else ctiMissingLogin.push(row.number);
          if (cmSec) ctiExistingAcd.push(row.number);
          else ctiMissingAcd.push(row.number);
        }
      }
    }

    const fmtLine = (label: string, nums: string[], prefix = '') =>
      nums.length > 0
        ? `${label} (${nums.length}건): ${summarizeNumbers(nums.map((n) => `${prefix}${n}`), 6)}`
        : null;

    const existingLines: string[] = [
      ...(pbxKnown
        ? [fmtLine('PBX 내선', pbxExistingDn), fmtLine('PBX CTI', pbxExistingCti)]
        : []),
      fmtLine('Agent DN', dnExistingAgentDn),
      fmtLine('Place', dnExistingPlace, 'P'),
      fmtLine('Agent Login', ctiExistingLogin),
      fmtLine('ACD Position', ctiExistingAcd),
    ].filter((x): x is string => Boolean(x));

    const createMissingLines: string[] = [
      ...(pbxKnown
        ? [fmtLine('PBX 내선', pbxMissingDn), fmtLine('PBX CTI', pbxMissingCti)]
        : [fmtLine('PBX 내선 (미조회)', pbxMissingDn), fmtLine('PBX CTI (미조회)', pbxMissingCti)]),
      fmtLine('Agent DN', dnMissingAgentDn),
      fmtLine('Place', dnMissingPlace, 'P'),
      fmtLine('Agent Login', ctiMissingLogin),
      fmtLine('ACD Position', ctiMissingAcd),
    ].filter((x): x is string => Boolean(x));

    const deleteMissingLines: string[] = [
      ...(pbxKnown ? [fmtLine('PBX 내선', pbxMissingDn), fmtLine('PBX CTI', pbxMissingCti)] : []),
      fmtLine('Agent DN', dnMissingAgentDn),
      fmtLine('Place', dnMissingPlace, 'P'),
      fmtLine('Agent Login', ctiMissingLogin),
      fmtLine('ACD Position', ctiMissingAcd),
    ].filter((x): x is string => Boolean(x));

    const canCreateFromLookup =
      cmReady &&
      (!pbxKnown ||
        pbxMissingDn.length > 0 ||
        pbxMissingCti.length > 0 ||
        dnMissingAgentDn.length > 0 ||
        dnMissingPlace.length > 0 ||
        ctiMissingLogin.length > 0 ||
        ctiMissingAcd.length > 0);

    const hasPartialCreate = canCreateFromLookup && existingLines.length > 0;
    const canDeleteFromLookup = cmReady && existingLines.length > 0;
    const hasPartialDelete = canDeleteFromLookup && deleteMissingLines.length > 0;

    return {
      pbxKnown,
      cmReady,
      pbxExistingDn,
      pbxMissingDn,
      pbxExistingCti,
      pbxMissingCti,
      dnExistingAgentDn,
      dnMissingAgentDn,
      dnExistingPlace,
      dnMissingPlace,
      ctiExistingLogin,
      ctiMissingLogin,
      ctiExistingAcd,
      ctiMissingAcd,
      existingLines,
      missingLines: createMissingLines,
      deleteMissingLines,
      canCreateFromLookup,
      hasPartialCreate,
      canDeleteFromLookup,
      hasPartialDelete,
    };
  }, [unifiedLookupRows, pbxCheckRes, cmCheckRes, cmCheckError]);

  const confirmLookupPartialCreate = (plan: ScopedCreatePlan) => {
    setLookupPartialModal(null);
    setScopedDeletePlan(null);
    setScopedCreatePlan(plan);
    setDupModalConflicts(null);
    setPbxExecRes(null);
    setManualOxeScript('');
    setCmActionResults([]);
    setCmDoneSummary(null);
    setDoAgentDn(plan.dnAgentDnList.length > 0);
    setDoPlace(plan.dnPlaceList.length > 0);
    setDoAgentLogin(plan.ctiLoginList.length > 0);
    setDoAcdPosition(plan.ctiAcdList.length > 0);
    if (plan.skipPbx) {
      setPbxDoneSummary('기존 PBX 사용 — 추가 생성 없음 (건너뜀)');
      notify('이미 존재하는 PBX는 건너뛰고 없는 Config 항목 생성 단계로 이동합니다.', 'info');
    } else {
      setPbxDoneSummary(null);
    }
    setFlow('create');
  };

  const handleLookupCreateClick = () => {
    if (!selectedCustomer || !parsed.ok || !canWrite || !lookupAnalysis.canCreateFromLookup) return;
    const plan: ScopedCreatePlan = {
      pbxDnList: lookupAnalysis.pbxMissingDn,
      pbxCtiList: lookupAnalysis.pbxMissingCti,
      skipPbx:
        lookupAnalysis.pbxKnown &&
        lookupAnalysis.pbxMissingDn.length === 0 &&
        lookupAnalysis.pbxMissingCti.length === 0,
      dnAgentDnList: lookupAnalysis.dnMissingAgentDn,
      dnPlaceList: lookupAnalysis.dnMissingPlace,
      ctiLoginList: lookupAnalysis.ctiMissingLogin,
      ctiAcdList: lookupAnalysis.ctiMissingAcd,
    };
    if (lookupAnalysis.hasPartialCreate) {
      setLookupPartialModal({
        kind: 'create',
        existingLines: lookupAnalysis.existingLines,
        targetLines: lookupAnalysis.missingLines,
        pbxUnknownNote: !lookupAnalysis.pbxKnown
          ? 'PBX(OXE)는 미조회 상태이므로 PBX 단계에서는 전체 입력 번호 기준으로 진행됩니다.'
          : undefined,
        createPlan: plan,
      });
    } else {
      confirmLookupPartialCreate(plan);
    }
  };

  const confirmLookupPartialDelete = (plan: ScopedDeletePlan) => {
    setLookupPartialModal(null);
    setScopedCreatePlan(null);
    setScopedDeletePlan(plan);
    setDelCmDoneSummary(null);
    setDelPbxDoneSummary(null);
    setManualDeleteScript('');
    setCmActionResults([]);
    setPbxExecRes(null);
    setDoAgentDn(plan.hasAgentDn);
    setDoPlace(plan.hasPlace);
    setDoAgentLogin(plan.hasAgentLogin);
    setDoAcdPosition(plan.hasAcdPosition);
    setDeleteReady(true);
    setFlow('delete');
  };

  const handleLookupDeleteClick = () => {
    if (!selectedCustomer || !parsed.ok || !canWrite || !lookupAnalysis.canDeleteFromLookup) return;
    const cmDnSet = new Set([...lookupAnalysis.dnExistingAgentDn, ...lookupAnalysis.dnExistingPlace]);
    const cmCtiSet = new Set([...lookupAnalysis.ctiExistingLogin, ...lookupAnalysis.ctiExistingAcd]);
    const plan: ScopedDeletePlan = {
      pbxDnList: lookupAnalysis.pbxKnown ? lookupAnalysis.pbxExistingDn : parsed.dnList,
      pbxCtiList: lookupAnalysis.pbxKnown ? lookupAnalysis.pbxExistingCti : parsed.ctiList,
      skipPbx:
        lookupAnalysis.pbxKnown &&
        lookupAnalysis.pbxExistingDn.length === 0 &&
        lookupAnalysis.pbxExistingCti.length === 0,
      cmDnList: parsed.dnList.filter((d) => cmDnSet.has(d)),
      cmCtiList: parsed.ctiList.filter((c) => cmCtiSet.has(c)),
      hasAgentDn: lookupAnalysis.dnExistingAgentDn.length > 0,
      hasPlace: lookupAnalysis.dnExistingPlace.length > 0,
      hasAgentLogin: lookupAnalysis.ctiExistingLogin.length > 0,
      hasAcdPosition: lookupAnalysis.ctiExistingAcd.length > 0,
    };
    if (lookupAnalysis.hasPartialDelete) {
      setLookupPartialModal({
        kind: 'delete',
        existingLines: lookupAnalysis.deleteMissingLines,
        targetLines: lookupAnalysis.existingLines,
        pbxUnknownNote: !lookupAnalysis.pbxKnown
          ? 'PBX(OXE)는 미조회 상태이므로 조회된 Config 항목 외에 PBX 단계가 추가 실행될 수 있습니다.'
          : undefined,
        deletePlan: plan,
      });
    } else {
      confirmLookupPartialDelete(plan);
    }
  };

  const activePreset = useMemo(() => {
    const idx = parseInt(presetIdx, 10);
    return selectedCustomer?.oxePresets?.[idx] || selectedCustomer?.oxePresets?.[0] || null;
  }, [selectedCustomer, presetIdx]);

  const isFlowCompleted =
    (flow === 'create' && Boolean(pbxDoneSummary && cmDoneSummary)) ||
    (flow === 'delete' && Boolean(delCmDoneSummary && delPbxDoneSummary));

  const renderFlowConnector = (state: 'settled' | 'pending' | 'running' = 'settled') => (
    <div
      className={`prov-flow-connector${state === 'running' ? ' is-running' : state === 'pending' ? ' is-pending' : ''}`}
      aria-hidden="true"
    >
      <span className="prov-flow-connector-line" />
      <span className="prov-flow-connector-head" />
    </div>
  );

  const renderBusyCard = () => (
    <div className="prov-busy-card" key={`busy-${flow}-${busyLabel}`}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
        <Loader2 size={17} className="spin" style={{ color: 'var(--primary)' }} />
        <span style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text)' }}>
          {busyLabel || '처리 중...'}
        </span>
      </div>
      <div className="prov-busy-progress-track">
        <div className="prov-busy-progress-bar" />
      </div>
    </div>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      {/* Clean Top Sub-Header */}
      <div className="sub-header">
        <div className="block-title-group">
          <span className="block-accent" />
          <span className="block-title">내선 · CTI</span>

          {selectedCustomer && (
            <>
              <select
                className="select sm"
                style={{ width: 220 }}
                value={selectedCustomerName}
                onChange={(e) => setSelectedCustomerName(e.target.value)}
                disabled={allowedCustomers.length <= 1 || flow !== 'input'}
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

              <button
                type="button"
                className={`btn xs ${showCenterPaths ? 'primary' : ''}`}
                onClick={() => setShowCenterPaths((v) => !v)}
              >
                <FolderCog size={12} />
                <span>센터 경로</span>
              </button>
            </>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {sshStatus && (
            <span className={`pill ${sshReady ? 'ok' : 'warn'}`}>
              <Server size={11} />
              {sshReady
                ? `OXE SSH 연결됨 (Node ${sshStatus.activeNode}: ${
                    sshStatus.activeNode === 'B' ? sshStatus.sshHostB : sshStatus.sshHostA
                  })`
                : 'OXE SSH 미연동'}
            </span>
          )}
          {!sshReady && onOpenInfraSettings && (
            <button type="button" className="btn xs" onClick={onOpenInfraSettings}>
              <Settings size={11} /> SSH 설정
            </button>
          )}
          {!canWrite && <span className="pill warn">조회 전용</span>}
        </div>
      </div>

      {/* Main Content */}
      <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: 14 }}>
        {!selectedCustomer ? (
          /* STEP 1: Friendly Center Picker */
          <div className="card prov-center-card">
            <div className="block-header" style={{ marginBottom: 12 }}>
              <div className="block-title-group">
                <Building2 size={16} style={{ color: 'var(--primary)' }} />
                <span className="block-title">센터를 선택하세요</span>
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
                placeholder="센터명 또는 층/위치 검색 (예: GS네트웍스, LGEIT, 25층)..."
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
                    onClick={() => setSelectedCustomerName(c.name)}
                  >
                    <span className="ag-center-pick-name">{c.name}</span>
                    {c.floor && <span className="ag-center-pick-floor">{c.floor}</span>}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className={`prov-flow-stack${isFlowCompleted ? ' is-completed' : ''}`}>
            {/* Optional Config Path Drawer (Hidden unless requested) */}
            {showCenterPaths && (
              <div className="card prov-step-card prov-path-drawer" style={{ background: 'var(--surface-alt)', padding: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <strong style={{ fontSize: 12.5 }}>{selectedCustomer.name} — Genesys Config 저장 경로</strong>
                  <button type="button" className="btn xs" onClick={() => setShowCenterPaths(false)}>
                    <X size={11} /> 닫기
                  </button>
                </div>
                <div className="mono" style={{ fontSize: 11.5, color: 'var(--muted)', lineHeight: 1.55 }}>
                  <div>• Agent DN: {(selectedCustomer.agentDn || []).join(' > ') || '-'}</div>
                  <div>• Place: {(selectedCustomer.place || []).join(' > ') || '-'}</div>
                  <div>• Agent Login: {(selectedCustomer.agentLogin || []).join(' > ') || '-'}</div>
                  <div>• ACD Position: {(selectedCustomer.acdPosition || []).join(' > ') || '-'}</div>
                </div>
              </div>
            )}

            {/* STEP 2: Number Input (Editable in 'input' flow -> Compact numbers-only bar once advanced) */}
            {flow === 'input' ? (
              <div className="card prov-step-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className="block-header" style={{ marginBottom: 0 }}>
                  <div className="block-title-group">
                    <span className="block-accent" />
                    <span className="block-title">내선 · CTI 번호 입력</span>
                  </div>
                  <span className="block-subtitle">
                    3XXXX = 내선 · 7XXXX = CTI ID 자동 인식 (공백 · 줄바꿈 · 쉼표 구분, 범위 ~)
                  </span>
                </div>

                <textarea
                  className="textarea mono"
                  rows={5}
                  value={unifiedRaw}
                  onChange={(e) => setUnifiedRaw(e.target.value)}
                  placeholder={'예) 31001~31005\n71001, 71002 71003'}
                  autoFocus
                  style={{ fontSize: 13.5, lineHeight: 1.6 }}
                />

                {/* Syntax Error Notice */}
                {parsed.errors.length > 0 && (
                  <div className="prov-error-banner">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
                      <AlertTriangle size={14} />
                      <span>입력 문법 오류가 있습니다 ({parsed.errors.length}건). 아래 오류를 수정하면 진행 버튼이 표시됩니다.</span>
                    </div>
                    <ul style={{ margin: '2px 0 0 18px', padding: 0, lineHeight: 1.5 }}>
                      {parsed.errors.map((err, i) => (
                        <li key={i}>{err}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Valid Recognition Summary & Action Buttons */}
                {parsed.ok && (
                  <div className="prov-input-ready-reveal">
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                      {parsed.dnList.length > 0 && (
                        <span className="pill ok">
                          내선 (3XXXX): <strong>{parsed.dnList.length}건</strong>
                          <span className="mono" style={{ opacity: 0.85, marginLeft: 4 }}>
                            [{summarizeNumbers(parsed.dnList, 6)}]
                          </span>
                        </span>
                      )}
                      {parsed.ctiList.length > 0 && (
                        <span className="pill oxe">
                          CTI ID (7XXXX): <strong>{parsed.ctiList.length}건</strong>
                          <span className="mono" style={{ opacity: 0.85, marginLeft: 4 }}>
                            [{summarizeNumbers(parsed.ctiList, 6)}]
                          </span>
                        </span>
                      )}
                    </div>

                    <div className="prov-action-hero-row">
                      <button
                        type="button"
                        className="btn"
                        disabled={busy}
                        onClick={handleStartLookup}
                      >
                        <Search size={14} /> 조회하기
                      </button>
                      {canWrite && (
                        <>
                          <button
                            type="button"
                            className="btn primary"
                            disabled={busy}
                            onClick={handleStartCreate}
                          >
                            <Play size={14} /> 생성하기
                          </button>
                          <button
                            type="button"
                            className="btn danger"
                            disabled={busy}
                            onClick={handleStartDelete}
                          >
                            <Trash2 size={14} /> 삭제하기
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              /* Compact Numbers-Only Read-Only Strip when flow > 'input' */
              <div className={`prov-frozen-bar${isFlowCompleted ? ' is-centered' : ''}`}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <span className={`pill ${flow === 'delete' ? 'err' : flow === 'create' ? 'oxe' : 'neutral'}`}>
                    {flow === 'lookup' ? '조회' : flow === 'create' ? '생성' : '삭제'}
                  </span>
                  {parsed.dnList.length > 0 && (
                    <span className="mono" style={{ fontSize: 13 }}>
                      <strong>내선({parsed.dnList.length}):</strong> {summarizeNumbers(parsed.dnList)}
                    </span>
                  )}
                  {parsed.ctiList.length > 0 && (
                    <span className="mono" style={{ fontSize: 13 }}>
                      <strong>CTI({parsed.ctiList.length}):</strong> {summarizeNumbers(parsed.ctiList)}
                    </span>
                  )}
                </div>
                {!isFlowCompleted && (
                  <button
                    type="button"
                    className="prov-edit-num-btn"
                    disabled={busy}
                    onClick={resetWorkflowState}
                    title="입력한 번호를 수정하려면 클릭하세요"
                  >
                    <Edit3 size={13} /> 번호 수정
                  </button>
                )}
              </div>
            )}

            {/* ==================== FLOW A: 조회하기 (PBX + Config Simultaneous) ==================== */}
            {flow === 'lookup' && (
              <>
                {renderFlowConnector(busy ? 'running' : 'settled')}
                {busy ? (
                  renderBusyCard()
                ) : (
                  <>
                    <div className="card prov-step-card is-wide is-flow-child" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div className="block-header" style={{ marginBottom: 0 }}>
                  <div className="block-title-group">
                    <Search size={15} style={{ color: 'var(--primary)' }} />
                    <span className="block-title">PBX · Genesys Config 통합 조회 결과</span>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {pbxCheckRes && (
                      <span className={`pill ${pbxCheckRes.ok ? 'ok' : 'warn'}`}>
                        PBX: {pbxCheckRes.ok ? `${pbxCheckRes.nodeLabel} (${pbxCheckRes.elapsedSeconds}초)` : '조회 미완료'}
                      </span>
                    )}
                    <span className={`pill ${cmCheckError ? 'err' : 'ok'}`}>
                      Config: {cmCheckError ? '오류' : `${cmCheckRes?.findResults?.length || 0}항목`}
                    </span>
                  </div>
                </div>

                {pbxCheckRes && !pbxCheckRes.ok && (
                  <div className="prov-error-banner" style={{ background: 'var(--warn-bg)', borderColor: 'var(--warn-border)', color: 'var(--warn-fg)' }}>
                    <strong>PBX(OXE) 안내:</strong> {pbxCheckRes.error}
                  </div>
                )}
                {cmCheckError && (
                  <div className="prov-error-banner">
                    <strong>Genesys Config 오류:</strong> {cmCheckError}
                  </div>
                )}

                <div className="table-wrap" style={{ maxHeight: 380 }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>번호</th>
                        <th>구분</th>
                        <th>PBX (OXE)</th>
                        <th>Genesys Config (1차)</th>
                        <th>Genesys Config (2차)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {unifiedLookupRows.map((row) => (
                        <tr key={row.number}>
                          <td className="mono" style={{ fontWeight: 700 }}>{row.number}</td>
                          <td>
                            <span className={`pill ${row.kind === 'DN' ? 'ok' : 'oxe'}`}>
                              {row.kind === 'DN' ? '내선' : 'CTI ID'}
                            </span>
                          </td>
                          <td>
                            {!pbxCheckRes?.ok ? (
                              <span style={{ color: 'var(--muted)', fontSize: 11.5 }}>미조회 (SSH 필요)</span>
                            ) : row.pbxItem?.exists ? (
                              <span className="pill warn">
                                사용 중 · {row.pbxItem.customerName || 'unknown'}
                                {row.pbxItem.entityNo ? ` (E:${row.pbxItem.entityNo}` : ' ('}
                                {row.pbxItem.pgs && row.pbxItem.pgs.length > 0 ? ` PG:${row.pbxItem.pgs.join(',')})` : ')'}
                              </span>
                            ) : (
                              <span className="pill ok">미사용</span>
                            )}
                          </td>
                          <td>
                            {row.cmPrimary ? (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                                <span className={`pill ${row.cmPrimary.count > 0 ? 'warn' : 'ok'}`}>
                                  {row.cmPrimary.category}: {row.cmPrimary.count > 0 ? `존재 (${row.cmPrimary.count})` : '미사용'}
                                </span>
                                {row.cmPrimary.matches?.length > 0 && (
                                  <span className="mono" style={{ fontSize: 10.5, color: 'var(--muted)' }}>
                                    {row.cmPrimary.matches.join(' | ')}
                                  </span>
                                )}
                              </div>
                            ) : (
                              '-'
                            )}
                          </td>
                          <td>
                            {row.cmSecondary ? (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                                <span className={`pill ${row.cmSecondary.count > 0 ? 'warn' : 'ok'}`}>
                                  {row.cmSecondary.category}: {row.cmSecondary.count > 0 ? `존재 (${row.cmSecondary.count})` : '미사용'}
                                </span>
                                {row.cmSecondary.matches?.length > 0 && (
                                  <span className="mono" style={{ fontSize: 10.5, color: 'var(--muted)' }}>
                                    {row.cmSecondary.matches.join(' | ')}
                                  </span>
                                )}
                              </div>
                            ) : (
                              '-'
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {canWrite && (lookupAnalysis.canCreateFromLookup || lookupAnalysis.canDeleteFromLookup) && (
                  <div className="prov-action-hero-row">
                    {lookupAnalysis.canCreateFromLookup && (
                      <button type="button" className="btn primary" onClick={handleLookupCreateClick}>
                        <Play size={13} /> 이 번호로 생성하기
                      </button>
                    )}
                    {lookupAnalysis.canDeleteFromLookup && (
                      <button type="button" className="btn danger" onClick={handleLookupDeleteClick}>
                        <Trash2 size={13} /> 이 번호로 삭제하기
                      </button>
                    )}
                  </div>
                )}
              </div>
                    <div className="prov-home-action-row">
                      <button
                        type="button"
                        className="btn primary prov-home-btn"
                        onClick={handleReturnToCenterPicker}
                      >
                        <RotateCcw size={13} /> 처음으로
                      </button>
                    </div>
                  </>
                )}
              </>
            )}

            {/* ==================== FLOW B: 생성하기 (Duplicate -> PBX -> Config) ==================== */}
            {flow === 'create' && (
              <>
                {(busy || pbxDoneSummary || !dupModalConflicts) &&
                  renderFlowConnector(!pbxDoneSummary ? (busy ? 'running' : 'pending') : 'settled')}

                {/* STEP B2: PBX Create UI First */}
                {pbxDoneSummary ? (
                  <div className="prov-trail-done">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 13 }}>
                      <CheckCircle2 size={16} />
                      <span>PBX 생성 ---생성됨</span>
                      <span className="mono" style={{ fontSize: 12, fontWeight: 500 }}>({pbxDoneSummary})</span>
                    </div>
                  </div>
                ) : busy ? (
                  renderBusyCard()
                ) : (
                  !dupModalConflicts && (
                    <div className="card prov-step-card is-flow-child" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                      <div className="block-header" style={{ marginBottom: 0 }}>
                        <div className="block-title-group">
                          <span className="block-accent oxe" />
                          <Terminal size={15} />
                          <span className="block-title">1단계 · PBX (OXE) 먼저 생성</span>
                        </div>
                        <button
                          type="button"
                          className="btn xs"
                          onClick={() => setEditOxeParams((v) => !v)}
                        >
                          <Edit3 size={11} /> {editOxeParams ? '파라미터 닫기' : 'Entity/PG 확인'}
                        </button>
                      </div>

                      <div className="prov-param-strip mono">
                        <span>
                          프리셋: <strong>{activePreset?.label || '기본값'}</strong> · Entity{' '}
                          <strong>{entityNo || '미지정'}</strong> · Agent PG <strong>{agentPg || '미지정'}</strong> · Node{' '}
                          <strong>{nodeNumber}</strong>
                        </span>
                        <span style={{ color: 'var(--muted)' }}>
                          기준 Profile: 내선 {profExt} / Login {profLogin}
                        </span>
                      </div>

                      {scopedCreatePlan && (
                        <div className="prov-param-strip mono" style={{ borderColor: 'var(--primary)', background: 'var(--chip-bg)', color: 'var(--chip-fg)' }}>
                          <span>
                            <strong>신규 생성 대상 (기존 제외):</strong>{' '}
                            {scopedCreatePlan.pbxDnList.length > 0 ? `내선 ${summarizeNumbers(scopedCreatePlan.pbxDnList, 6)}` : ''}
                            {scopedCreatePlan.pbxDnList.length > 0 && scopedCreatePlan.pbxCtiList.length > 0 ? ' · ' : ''}
                            {scopedCreatePlan.pbxCtiList.length > 0 ? `CTI ${summarizeNumbers(scopedCreatePlan.pbxCtiList, 6)}` : ''}
                          </span>
                        </div>
                      )}

                      {(editOxeParams ||
                        ((scopedCreatePlan ? scopedCreatePlan.pbxCtiList.length > 0 : parsed.ctiList.length > 0) &&
                          (!entityNo.trim() || !agentPg.trim())) ||
                        (selectedCustomer.oxePresets || []).length > 1) && (
                        <div className="prov-oxe-param-grid">
                          <div>
                            <label className="field-label">센터 OXE 프리셋</label>
                            <select className="select sm" value={presetIdx} onChange={(e) => applyPreset(e.target.value)}>
                              <option value="">-- 직접 입력 --</option>
                              {(selectedCustomer.oxePresets || []).map((p, idx) => (
                                <option key={idx} value={String(idx)}>
                                  {p.label}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="field-label">Entity NO</label>
                            <input className="input sm mono" value={entityNo} onChange={(e) => setEntityNo(e.target.value)} />
                          </div>
                          <div>
                            <label className="field-label">Agent PG</label>
                            <input className="input sm mono" value={agentPg} onChange={(e) => setAgentPg(e.target.value)} />
                          </div>
                          <div>
                            <label className="field-label">기준 내선</label>
                            <input className="input sm mono" value={profExt} onChange={(e) => setProfExt(e.target.value)} />
                          </div>
                          <div>
                            <label className="field-label">기준 Login</label>
                            <input className="input sm mono" value={profLogin} onChange={(e) => setProfLogin(e.target.value)} />
                          </div>
                          <div>
                            <label className="field-label">Node</label>
                            <input className="input sm mono" value={nodeNumber} onChange={(e) => setNodeNumber(e.target.value)} />
                          </div>
                        </div>
                      )}

                      {pbxExecRes && !pbxExecRes.ok && (
                        <div className="prov-error-banner">
                          <strong>{pbxExecRes.message}</strong>
                          {(pbxExecRes.stdoutText || pbxExecRes.stderrText) && (
                            <pre className="console-box" style={{ maxHeight: 110, margin: 0 }}>
                              {[pbxExecRes.stderrText, pbxExecRes.stdoutText].filter(Boolean).join('\n')}
                            </pre>
                          )}
                        </div>
                      )}

                      {sshReady ? (
                        <div className="prov-action-hero-row">
                          <button type="button" className="btn oxe" onClick={handleExecutePbxCreate}>
                            <Play size={14} /> PBX 생성 자동 전송
                          </button>
                        </div>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                          <div className="prov-error-banner" style={{ background: 'var(--warn-bg)', borderColor: 'var(--warn-border)', color: 'var(--warn-fg)' }}>
                            <span>
                              현재 OXE SSH 자동연동이 설정되지 않았습니다. [시스템 · 관리자 &gt; 인프라 · Config 설정]에서 OXE SSH 계정을 설정하거나, 임시로 아래 버튼으로 생성 스크립트를 복사할 수 있습니다.
                            </span>
                          </div>
                          {manualOxeScript && (
                            <pre className="console-box" style={{ maxHeight: 150, margin: 0 }}>
                              {manualOxeScript}
                            </pre>
                          )}
                          <div className="prov-action-hero-row">
                            {onOpenInfraSettings && (
                              <button type="button" className="btn sm" onClick={onOpenInfraSettings}>
                                <Settings size={12} /> OXE SSH 설정 이동
                              </button>
                            )}
                            <button type="button" className="btn oxe" onClick={handleManualCopyAndAdvancePbx}>
                              <Copy size={13} /> 생성 스크립트 복사 후 다음 단계
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )
                )}

                {/* STEP B3: Genesys Config Create UI (ONLY shown after PBX completed!) */}
                {pbxDoneSummary && (
                  <>
                    {renderFlowConnector(cmDoneSummary ? 'settled' : busy ? 'running' : 'pending')}
                    {cmDoneSummary ? (
                      <div className="prov-trail-done">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 13 }}>
                          <CheckCircle2 size={16} />
                          <span>Genesys Config ---생성됨</span>
                          <span className="mono" style={{ fontSize: 12, fontWeight: 500 }}>({cmDoneSummary})</span>
                        </div>
                      </div>
                    ) : busy ? (
                      renderBusyCard()
                    ) : (
                      <div className="card prov-step-card is-flow-child" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                        <div className="block-header" style={{ marginBottom: 0 }}>
                          <div className="block-title-group">
                            <span className="block-accent" />
                            <span className="block-title">2단계 · Genesys Config 생성</span>
                          </div>
                          <span className="block-subtitle">클릭 또는 드래그로 생성할 항목을 토글하세요</span>
                        </div>

                        <ConfigObjectGallery
                          items={[
                            {
                              key: 'dn',
                              checked: doAgentDn,
                              disabled: (scopedCreatePlan ? scopedCreatePlan.dnAgentDnList.length : parsed.dnList.length) === 0,
                              label: 'Agent DN',
                              subLabel:
                                (scopedCreatePlan ? scopedCreatePlan.dnAgentDnList.length : parsed.dnList.length) > 0
                                  ? `내선 ${(scopedCreatePlan ? scopedCreatePlan.dnAgentDnList : parsed.dnList).length}건`
                                  : scopedCreatePlan && parsed.dnList.length > 0
                                  ? '이미 존재함'
                                  : '번호 없음',
                              onChange: setDoAgentDn,
                            },
                            {
                              key: 'place',
                              checked: doPlace,
                              disabled: (scopedCreatePlan ? scopedCreatePlan.dnPlaceList.length : parsed.dnList.length) === 0,
                              label: 'Place',
                              subLabel:
                                (scopedCreatePlan ? scopedCreatePlan.dnPlaceList.length : parsed.dnList.length) > 0
                                  ? `단말 ${(scopedCreatePlan ? scopedCreatePlan.dnPlaceList : parsed.dnList).length}건`
                                  : scopedCreatePlan && parsed.dnList.length > 0
                                  ? '이미 존재함'
                                  : '번호 없음',
                              onChange: setDoPlace,
                            },
                            {
                              key: 'login',
                              checked: doAgentLogin,
                              disabled: (scopedCreatePlan ? scopedCreatePlan.ctiLoginList.length : parsed.ctiList.length) === 0,
                              label: 'Agent Login',
                              subLabel:
                                (scopedCreatePlan ? scopedCreatePlan.ctiLoginList.length : parsed.ctiList.length) > 0
                                  ? `CTI ${(scopedCreatePlan ? scopedCreatePlan.ctiLoginList : parsed.ctiList).length}건`
                                  : scopedCreatePlan && parsed.ctiList.length > 0
                                  ? '이미 존재함'
                                  : '번호 없음',
                              onChange: setDoAgentLogin,
                            },
                            {
                              key: 'acd',
                              checked: doAcdPosition,
                              disabled: (scopedCreatePlan ? scopedCreatePlan.ctiAcdList.length : parsed.ctiList.length) === 0,
                              label: 'ACD Position',
                              subLabel:
                                (scopedCreatePlan ? scopedCreatePlan.ctiAcdList.length : parsed.ctiList.length) > 0
                                  ? `CTI ${(scopedCreatePlan ? scopedCreatePlan.ctiAcdList : parsed.ctiList).length}건`
                                  : scopedCreatePlan && parsed.ctiList.length > 0
                                  ? '이미 존재함'
                                  : '번호 없음',
                              onChange: setDoAcdPosition,
                            },
                          ]}
                        />

                        <div className="prov-action-hero-row">
                          <button type="button" className="btn primary" onClick={handleExecuteCmCreate}>
                            <Play size={14} /> Config 생성
                          </button>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </>
            )}

            {/* ==================== FLOW C: 삭제하기 (Query -> Confirm -> Config 4종 -> PBX) ==================== */}
            {flow === 'delete' && (busy || deleteReady) && (
              <>
                {!deleteReady ? (
                  <>
                    {renderFlowConnector('running')}
                    {renderBusyCard()}
                  </>
                ) : (
                  <>
                    {renderFlowConnector(!delCmDoneSummary && busy ? 'running' : !delCmDoneSummary ? 'pending' : 'settled')}

                    {delCmDoneSummary && (
                      <>
                        <div className="prov-trail-done del">
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 13 }}>
                            <CheckCircle2 size={16} />
                            <span>Genesys Config 4종 ---삭제됨</span>
                            <span className="mono" style={{ fontSize: 12, fontWeight: 500 }}>({delCmDoneSummary})</span>
                          </div>
                        </div>
                        {renderFlowConnector(delPbxDoneSummary ? 'settled' : busy ? 'running' : 'pending')}
                      </>
                    )}

                    {delPbxDoneSummary ? (
                      <div className="prov-trail-done del">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 13 }}>
                          <CheckCircle2 size={16} />
                          <span>PBX (OXE) ---삭제됨</span>
                          <span className="mono" style={{ fontSize: 12, fontWeight: 500 }}>({delPbxDoneSummary})</span>
                        </div>
                      </div>
                    ) : busy ? (
                      renderBusyCard()
                    ) : (
                      <div className="card prov-step-card is-wide is-flow-child" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <div className="block-header" style={{ marginBottom: 0 }}>
                      <div className="block-title-group">
                        <Trash2 size={15} style={{ color: 'var(--err-fg)' }} />
                        <span className="block-title">삭제 대상 조회 결과 (삭제 순서: Config 4종 → PBX)</span>
                      </div>
                    </div>

                    {(!scopedDeletePlan ||
                      scopedDeletePlan.hasAgentDn ||
                      scopedDeletePlan.hasPlace ||
                      scopedDeletePlan.hasAgentLogin ||
                      scopedDeletePlan.hasAcdPosition) ? (
                      <ConfigObjectGallery
                        items={[
                          {
                            key: 'dn',
                            checked: doAgentDn,
                            disabled: scopedDeletePlan ? !scopedDeletePlan.hasAgentDn : parsed.dnList.length === 0,
                            label: 'Agent DN',
                            subLabel: scopedDeletePlan
                              ? scopedDeletePlan.hasAgentDn
                                ? '존재함 (삭제)'
                                : '미존재'
                              : parsed.dnList.length > 0
                              ? `내선 ${parsed.dnList.length}건`
                              : '번호 없음',
                            onChange: setDoAgentDn,
                          },
                          {
                            key: 'place',
                            checked: doPlace,
                            disabled: scopedDeletePlan ? !scopedDeletePlan.hasPlace : parsed.dnList.length === 0,
                            label: 'Place',
                            subLabel: scopedDeletePlan
                              ? scopedDeletePlan.hasPlace
                                ? '존재함 (삭제)'
                                : '미존재'
                              : parsed.dnList.length > 0
                              ? `단말 ${parsed.dnList.length}건`
                              : '번호 없음',
                            onChange: setDoPlace,
                          },
                          {
                            key: 'login',
                            checked: doAgentLogin,
                            disabled: scopedDeletePlan ? !scopedDeletePlan.hasAgentLogin : parsed.ctiList.length === 0,
                            label: 'Agent Login',
                            subLabel: scopedDeletePlan
                              ? scopedDeletePlan.hasAgentLogin
                                ? '존재함 (삭제)'
                                : '미존재'
                              : parsed.ctiList.length > 0
                              ? `CTI ${parsed.ctiList.length}건`
                              : '번호 없음',
                            onChange: setDoAgentLogin,
                          },
                          {
                            key: 'acd',
                            checked: doAcdPosition,
                            disabled: scopedDeletePlan ? !scopedDeletePlan.hasAcdPosition : parsed.ctiList.length === 0,
                            label: 'ACD Position',
                            subLabel: scopedDeletePlan
                              ? scopedDeletePlan.hasAcdPosition
                                ? '존재함 (삭제)'
                                : '미존재'
                              : parsed.ctiList.length > 0
                              ? `CTI ${parsed.ctiList.length}건`
                              : '번호 없음',
                            onChange: setDoAcdPosition,
                          },
                        ]}
                      />
                    ) : (
                      <div className="prov-param-strip mono">
                        <span>조회된 Genesys Config 객체가 없습니다. 아래 버튼으로 PBX만 삭제합니다.</span>
                      </div>
                    )}

                    <div className="table-wrap" style={{ maxHeight: 280 }}>
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>번호</th>
                            <th>구분</th>
                            <th>Genesys Config 삭제 대상</th>
                            <th>PBX 삭제 대상</th>
                          </tr>
                        </thead>
                        <tbody>
                          {unifiedLookupRows
                            .filter((row) => {
                              if (!scopedDeletePlan) return true;
                              const hasCm =
                                (row.cmPrimary && row.cmPrimary.count > 0) ||
                                (row.cmSecondary && row.cmSecondary.count > 0);
                              const hasPbx = !pbxCheckRes?.ok || Boolean(row.pbxItem?.exists);
                              return Boolean(hasCm || hasPbx);
                            })
                            .map((row) => {
                            const cmHits = [row.cmPrimary, row.cmSecondary].filter(
                              (x): x is CmFindResultItem => Boolean(x && x.count > 0)
                            );
                            return (
                              <tr key={row.number}>
                                <td className="mono" style={{ fontWeight: 700 }}>{row.number}</td>
                                <td>{row.kind === 'DN' ? '내선' : 'CTI ID'}</td>
                                <td>
                                  {cmHits.length > 0 ? (
                                    <span className="pill warn">
                                      {cmHits.map((h) => `${h.category}(${h.count})`).join(' · ')}
                                    </span>
                                  ) : (
                                    <span style={{ color: 'var(--muted)', fontSize: 11.5 }}>Config 미존재</span>
                                  )}
                                </td>
                                <td>
                                  {!pbxCheckRes?.ok ? (
                                    <span className="mono" style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                                      Subscriber {row.number}
                                    </span>
                                  ) : row.pbxItem?.exists ? (
                                    <span className="pill warn">
                                      사용 중 · {row.pbxItem.customerName || 'unknown'}
                                    </span>
                                  ) : (
                                    <span style={{ color: 'var(--muted)', fontSize: 11.5 }}>PBX 미존재</span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    <div className="prov-action-hero-row">
                      <button
                        type="button"
                        className="btn danger"
                        onClick={() => {
                          setDeleteConfirmText('');
                          setDeleteConfirmOpen(true);
                        }}
                      >
                        <Trash2 size={14} />{' '}
                        {scopedDeletePlan?.skipPbx
                          ? '삭제 실행 (Config만)'
                          : '삭제 실행 (Config → PBX)'}
                      </button>
                    </div>
                  </div>
                    )}

                    {manualDeleteScript && (
                      <div className="card prov-step-card" style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 6 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <strong style={{ fontSize: 12.5 }}>PBX 수동 삭제 스크립트 (복사됨)</strong>
                          <button
                            type="button"
                            className="btn xs"
                            onClick={() => {
                              navigator.clipboard.writeText(manualDeleteScript);
                              notify('삭제 스크립트를 다시 복사했습니다.', 'ok');
                            }}
                          >
                            <Copy size={11} /> 복사
                          </button>
                        </div>
                        <pre className="console-box" style={{ maxHeight: 140, margin: 0 }}>
                          {manualDeleteScript}
                        </pre>
                      </div>
                    )}
                  </>
                )}
              </>
            )}

            {isFlowCompleted && !busy && (
              <div className="prov-home-action-row">
                <button
                  type="button"
                  className="btn primary prov-home-btn"
                  onClick={handleReturnToCenterPicker}
                >
                  <RotateCcw size={13} /> 처음으로
                </button>
              </div>
            )}

            {/* Compact Config Execution Failures Table if any failure happened */}
            {cmActionResults.some((r) => (r.status || '').toUpperCase() === 'FAILED') && (
              <div className="card prov-step-card is-wide" style={{ padding: 14, marginTop: 14 }}>
                <strong style={{ fontSize: 12.5, color: 'var(--err-fg)' }}>Config 실패 상세 내역</strong>
                <div className="table-wrap" style={{ maxHeight: 200, marginTop: 6 }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>구분</th>
                        <th>이름</th>
                        <th>상태</th>
                        <th>경로</th>
                        <th>상세</th>
                      </tr>
                    </thead>
                    <tbody>
                      {cmActionResults.map((r, i) => (
                        <tr key={i}>
                          <td>{r.category}</td>
                          <td className="mono">{r.name}</td>
                          <td>
                            <span className={`pill ${(r.status || '').toUpperCase() === 'FAILED' ? 'err' : 'ok'}`}>
                              {r.status}
                            </span>
                          </td>
                          <td className="mono" style={{ fontSize: 11 }}>{r.path}</td>
                          <td style={{ fontSize: 11.5 }}>{r.detail || '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Duplicate Detection Warning Alert Modal (Create Flow) */}
      {dupModalConflicts && (
        <div
          className="modal-backdrop"
          onClick={() => {
            setDupModalConflicts(null);
            setFlow('input');
          }}
        >
          <div className="modal-card" style={{ width: 620 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--warn-fg)' }}>
                <AlertTriangle size={18} />
                <span style={{ fontWeight: 700 }}>중복 번호가 감지되었습니다</span>
              </div>
              <button
                className="btn xs"
                onClick={() => {
                  setDupModalConflicts(null);
                  setFlow('input');
                }}
              >
                닫기
              </button>
            </div>

            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                이미 사용 중인 번호가 있어 그대로 생성하면 충돌이 발생할 수 있습니다.
              </div>

              {dupModalConflicts.pbx.length > 0 && (
                <div className="card" style={{ padding: 10, background: 'var(--surface-alt)' }}>
                  <strong style={{ fontSize: 12 }}>PBX(OXE) 사용 중 ({dupModalConflicts.pbx.length}건)</strong>
                  <div className="mono" style={{ fontSize: 11.5, marginTop: 6, lineHeight: 1.6 }}>
                    {dupModalConflicts.pbx.map((p) => (
                      <div key={`${p.kind}-${p.number}`}>
                        • {p.kind === 'E' ? '내선' : 'CTI'} <strong>{p.number}</strong> — {p.customerName || 'unknown'}
                        {p.entityNo ? ` (Entity ${p.entityNo}` : ' ('}
                        {p.pgs?.length ? `, PG ${p.pgs.join(',')})` : ')'}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {dupModalConflicts.cm.length > 0 && (
                <div className="card" style={{ padding: 10, background: 'var(--surface-alt)' }}>
                  <strong style={{ fontSize: 12 }}>Genesys Config 이미 존재 ({dupModalConflicts.cm.length}건)</strong>
                  <div className="mono" style={{ fontSize: 11.5, marginTop: 6, lineHeight: 1.6 }}>
                    {dupModalConflicts.cm.map((c, idx) => (
                      <div key={idx}>
                        • {c.category} <strong>{c.name}</strong> ({c.count}건) — {(c.matches || []).join(' | ')}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="modal-footer">
              <button
                type="button"
                className="btn sm primary"
                onClick={() => {
                  setDupModalConflicts(null);
                  setFlow('input');
                }}
              >
                번호 수정하기
              </button>
              <button
                type="button"
                className="btn sm"
                onClick={() => setDupModalConflicts(null)}
              >
                경고 확인 후 계속 진행
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Lookup Partial Create/Delete Confirmation Modal */}
      {lookupPartialModal && (
        <div className="modal-backdrop" onClick={() => setLookupPartialModal(null)}>
          <div className="modal-card" style={{ width: 600 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  color: lookupPartialModal.kind === 'create' ? 'var(--primary)' : 'var(--warn-fg)',
                }}
              >
                <AlertTriangle size={18} />
                <span style={{ fontWeight: 700 }}>
                  {lookupPartialModal.kind === 'create'
                    ? '일부 항목만 생성 가능 (없는 항목만 생성)'
                    : '일부 항목만 삭제 가능 (조회된 항목만 삭제)'}
                </span>
              </div>
              <button className="btn xs" onClick={() => setLookupPartialModal(null)}>
                닫기
              </button>
            </div>

            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontSize: 12.5, color: 'var(--text)', lineHeight: 1.5 }}>
                {lookupPartialModal.kind === 'create'
                  ? '일부 항목은 이미 존재합니다. 이미 존재하는 항목은 건너뛰고 아래 없는 항목만 생성하시겠습니까?'
                  : '입력한 번호 중 일부만 조회되었습니다. 존재하는 아래 항목만 대상으로 삭제를 진행하시겠습니까?'}
              </div>

              {lookupPartialModal.kind === 'create' ? (
                <>
                  <div className="card" style={{ padding: 10, background: 'var(--ok-bg)', borderColor: 'var(--ok-border)' }}>
                    <strong style={{ fontSize: 12, color: 'var(--ok-fg)' }}>
                      신규 생성 대상 (없는 항목만 생성)
                    </strong>
                    <div className="mono" style={{ fontSize: 11.5, marginTop: 6, lineHeight: 1.6 }}>
                      {lookupPartialModal.targetLines.map((line, i) => (
                        <div key={i}>• {line}</div>
                      ))}
                    </div>
                  </div>
                  <div className="card" style={{ padding: 10, background: 'var(--surface-alt)' }}>
                    <strong style={{ fontSize: 12, color: 'var(--muted)' }}>
                      이미 존재하여 제외되는 항목
                    </strong>
                    <div className="mono" style={{ fontSize: 11.5, marginTop: 6, lineHeight: 1.6, color: 'var(--muted)' }}>
                      {lookupPartialModal.existingLines.map((line, i) => (
                        <div key={i}>• {line}</div>
                      ))}
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div className="card" style={{ padding: 10, background: 'var(--err-bg)', borderColor: 'var(--err-border)' }}>
                    <strong style={{ fontSize: 12, color: 'var(--err-fg)' }}>
                      조회되어 삭제 가능한 항목
                    </strong>
                    <div className="mono" style={{ fontSize: 11.5, marginTop: 6, lineHeight: 1.6 }}>
                      {lookupPartialModal.targetLines.map((line, i) => (
                        <div key={i}>• {line}</div>
                      ))}
                    </div>
                  </div>
                  <div className="card" style={{ padding: 10, background: 'var(--surface-alt)' }}>
                    <strong style={{ fontSize: 12, color: 'var(--muted)' }}>
                      존재하지 않아 제외되는 항목
                    </strong>
                    <div className="mono" style={{ fontSize: 11.5, marginTop: 6, lineHeight: 1.6, color: 'var(--muted)' }}>
                      {lookupPartialModal.existingLines.map((line, i) => (
                        <div key={i}>• {line}</div>
                      ))}
                    </div>
                  </div>
                </>
              )}

              {lookupPartialModal.pbxUnknownNote && (
                <div style={{ fontSize: 11.5, color: 'var(--warn-fg)' }}>
                  ※ {lookupPartialModal.pbxUnknownNote}
                </div>
              )}
            </div>

            <div className="modal-footer">
              <button
                type="button"
                className="btn sm"
                onClick={() => setLookupPartialModal(null)}
              >
                취소
              </button>
              {lookupPartialModal.kind === 'create' && lookupPartialModal.createPlan && (
                <button
                  type="button"
                  className="btn sm primary"
                  onClick={() => confirmLookupPartialCreate(lookupPartialModal.createPlan!)}
                >
                  <Play size={13} /> 없는 항목만 생성 진행
                </button>
              )}
              {lookupPartialModal.kind === 'delete' && lookupPartialModal.deletePlan && (
                <button
                  type="button"
                  className="btn sm danger"
                  onClick={() => confirmLookupPartialDelete(lookupPartialModal.deletePlan!)}
                >
                  <Trash2 size={13} /> 조회된 항목만 삭제 진행
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Typed Confirmation Modal ("삭제한다") */}
      {deleteConfirmOpen && (
        <div className="modal-backdrop" onClick={() => setDeleteConfirmOpen(false)}>
          <div className="modal-card" style={{ width: 520 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--err-fg)' }}>
                <AlertTriangle size={18} />
                <span style={{ fontWeight: 700 }}>정말 삭제하시겠습니까?</span>
              </div>
              <button className="btn xs" onClick={() => setDeleteConfirmOpen(false)}>
                취소
              </button>
            </div>

            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="prov-error-banner">
                <strong>실행 순서:</strong>
                <span>1) Genesys Config 삭제{scopedDeletePlan?.skipPbx ? ' (PBX 미존재로 2단계 생략)' : ''}</span>
                {!scopedDeletePlan?.skipPbx && <span>2) 이후 PBX (Alcatel OXE) 삭제</span>}
              </div>

              <div className="mono" style={{ fontSize: 12, lineHeight: 1.6 }}>
                {(() => {
                  const dnTargets = scopedDeletePlan
                    ? Array.from(new Set([...scopedDeletePlan.cmDnList, ...scopedDeletePlan.pbxDnList]))
                    : parsed.dnList;
                  const ctiTargets = scopedDeletePlan
                    ? Array.from(new Set([...scopedDeletePlan.cmCtiList, ...scopedDeletePlan.pbxCtiList]))
                    : parsed.ctiList;
                  return (
                    <>
                      {dnTargets.length > 0 && (
                        <div>
                          • 대상 내선 ({dnTargets.length}건): {summarizeNumbers(dnTargets, 10)}
                        </div>
                      )}
                      {ctiTargets.length > 0 && (
                        <div>
                          • 대상 CTI ({ctiTargets.length}건): {summarizeNumbers(ctiTargets, 10)}
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>

              <div>
                <label className="field-label" style={{ color: 'var(--err-fg)' }}>
                  계속하려면 아래 입력창에 <strong>삭제한다</strong> 를 정확히 입력하세요.
                </label>
                <input
                  className="input"
                  value={deleteConfirmText}
                  onChange={(e) => setDeleteConfirmText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && deleteConfirmText.trim() === '삭제한다') {
                      handleConfirmAndRunDelete();
                    }
                  }}
                  placeholder="삭제한다"
                  autoFocus
                />
              </div>
            </div>

            <div className="modal-footer">
              <button
                type="button"
                className="btn sm danger"
                disabled={deleteConfirmText.trim() !== '삭제한다'}
                onClick={handleConfirmAndRunDelete}
              >
                <Trash2 size={13} /> 최종 삭제 실행
              </button>
              <button type="button" className="btn sm" onClick={() => setDeleteConfirmOpen(false)}>
                취소
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
