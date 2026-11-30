import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileCode2,
  FolderCog,
  Play,
  Search,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import {
  BatchActionItemResult,
  CmFindResultItem,
  CustomerDto,
  OxeValidateResponse,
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
}

function normalizeStatusBadge(status: string): { cls: string; label: string } {
  const u = (status || '').trim().toUpperCase();
  if (u === 'CREATED') return { cls: 'ok', label: '생성 완료' };
  if (u === 'DELETED') return { cls: 'ok', label: '삭제 완료' };
  if (u === 'FAILED' || u === 'ERROR') return { cls: 'err', label: '실패' };
  if (u === 'SKIPPED') return { cls: 'warn', label: '건너뜀' };
  return { cls: 'warn', label: status || '-' };
}

export const ProvisionPage: React.FC<Props> = ({ customers, prefill, canWrite = true }) => {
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

  // Customer selection
  const [custSearch, setCustSearch] = useState('');
  const [selectedCustomerName, setSelectedCustomerName] = useState('');
  const [showCenterPaths, setShowCenterPaths] = useState(false);

  // VQueue / IVR per-customer toggles
  const [optVQueue, setOptVQueue] = useState(false);
  const [optIvr, setOptIvr] = useState(false);
  const [optSyncMsg, setOptSyncMsg] = useState('');

  // DN & CTI
  const [dnRaw, setDnRaw] = useState('');
  const [ctiRaw, setCtiRaw] = useState('');
  const [validation, setValidation] = useState<OxeValidateResponse | null>(null);

  // OXE Params
  const [presetIdx, setPresetIdx] = useState<string>('');
  const [entityNo, setEntityNo] = useState('');
  const [agentPg, setAgentPg] = useState('');
  const [profExt, setProfExt] = useState('31001');
  const [profLogin, setProfLogin] = useState('71001');
  const [nodeNumber, setNodeNumber] = useState('1');

  // Config checkboxes (tucked inside advanced inline section)
  const [doAgentDn, setDoAgentDn] = useState(true);
  const [doPlace, setDoPlace] = useState(true);
  const [doAgentLogin, setDoAgentLogin] = useState(true);
  const [doAcdPosition, setDoAcdPosition] = useState(true);
  const [skipDup, setSkipDup] = useState(false);

  // Progressive Disclosure toggles
  const [configOpen, setConfigOpen] = useState(true);
  const [showConfigAdvanced, setShowConfigAdvanced] = useState(false);
  const [oxeOpen, setOxeOpen] = useState(false);
  const [showOxeDelete, setShowOxeDelete] = useState(false);
  const [onlyProblemRows, setOnlyProblemRows] = useState(false);
  const [showLogsDrawer, setShowLogsDrawer] = useState(false);

  // Results & Script Preview (shown inline only after execution)
  const [resultMode, setResultMode] = useState<'none' | 'check' | 'action'>('none');
  const [actionVerb, setActionVerb] = useState<'생성' | '삭제'>('생성');
  const [findResults, setFindResults] = useState<CmFindResultItem[]>([]);
  const [actionResults, setActionResults] = useState<BatchActionItemResult[]>([]);
  const [actionMeta, setActionMeta] = useState<{
    created: number;
    deleted: number;
    skipped: number;
    failed: number;
    elapsed: number;
  } | null>(null);

  const [oxeScript, setOxeScript] = useState('');
  const [oxeModeLabel, setOxeModeLabel] = useState('');
  const [logs, setLogs] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  // Track pending DialPlan prefill overrides so customer preset defaults do not clobber them
  const pendingPrefillRef = useRef<ProvisionPrefill | null>(null);

  const filteredCustomers = useMemo(() => {
    const q = custSearch.trim().toLowerCase();
    if (!q) return allowedCustomers;
    return allowedCustomers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.floor || '').toLowerCase().includes(q)
    );
  }, [allowedCustomers, custSearch]);

  const selectedCustomer = useMemo(
    () => allowedCustomers.find((c) => c.name === selectedCustomerName) || null,
    [allowedCustomers, selectedCustomerName]
  );

  // Auto-select when user only has access to 1 center
  useEffect(() => {
    if (!selectedCustomerName && allowedCustomers.length === 1) {
      setSelectedCustomerName(allowedCustomers[0].name);
    }
  }, [allowedCustomers, selectedCustomerName]);

  // Apply external prefill (e.g. from DialPlan)
  useEffect(() => {
    if (!prefill) return;
    pendingPrefillRef.current = prefill;
    if (prefill.customerName) setSelectedCustomerName(prefill.customerName);
    if (prefill.dnSpec !== undefined) setDnRaw(prefill.dnSpec);
    if (prefill.ctiSpec !== undefined) setCtiRaw(prefill.ctiSpec);
    if (prefill.entityNo !== undefined) setEntityNo(prefill.entityNo);
    if (prefill.agentPg !== undefined) setAgentPg(prefill.agentPg);
  }, [prefill]);

  // Sync customer defaults on customer change
  useEffect(() => {
    setResultMode('none');
    setFindResults([]);
    setActionResults([]);
    setActionMeta(null);
    setOxeScript('');
    setOxeModeLabel('');
    setShowLogsDrawer(false);
    setOnlyProblemRows(false);

    if (!selectedCustomer) {
      setOptSyncMsg('');
      setPresetIdx('');
      return;
    }

    setOptVQueue(Boolean(selectedCustomer.useVQueue));
    setOptIvr(Boolean(selectedCustomer.useIvr));
    setOptSyncMsg('카탈로그 기준');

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
      if (pf?.entityNo !== undefined) setEntityNo(pf.entityNo);
      if (pf?.agentPg !== undefined) setAgentPg(pf.agentPg);
    }
  }, [selectedCustomer]);

  // Debounced live validation of DN/CTI inputs
  useEffect(() => {
    if (!dnRaw.trim() && !ctiRaw.trim()) {
      setValidation(null);
      return;
    }
    const timer = setTimeout(() => {
      api.validateOxe(dnRaw, ctiRaw).then(setValidation).catch(() => {});
    }, 220);
    return () => clearTimeout(timer);
  }, [dnRaw, ctiRaw]);

  const appendLogs = (lines: string[]) => {
    setLogs((prev) => [...prev.slice(-300), ...lines]);
  };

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

  const fillPresetRanges = () => {
    const idx = parseInt(presetIdx, 10);
    const p = selectedCustomer?.oxePresets?.[idx] || selectedCustomer?.oxePresets?.[0];
    if (!p) return;
    if (p.dnRange) setDnRaw(p.dnRange);
    if (p.ctiRange) setCtiRaw(p.ctiRange);
    notify('센터 프리셋 대역(DN/CTI)이 입력되었습니다.', 'info');
  };

  const handleCheckCenterOpts = async () => {
    if (!selectedCustomer) return notify('먼저 센터를 선택하세요.', 'warn');
    setBusy(true);
    try {
      const resp = await api.getCenterStatus(selectedCustomer.name);
      setOptVQueue(resp.vqueueExists);
      setOptIvr(resp.ivrExists);
      setOptSyncMsg(
        `Config 실조회: VQueue=${resp.vqueueExists ? 'O' : 'X'}, IVR=${resp.ivrExists ? 'O' : 'X'}`
      );
      appendLogs(resp.logs);
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleApplyCenterOpts = async () => {
    if (!selectedCustomer) return notify('먼저 센터를 선택하세요.', 'warn');
    setBusy(true);
    try {
      const resp = await api.applyCenterOptions({
        centerName: selectedCustomer.name,
        applyVQueue: true,
        wantVQueue: optVQueue,
        applyIvr: true,
        wantIvr: optIvr,
      });
      setOptVQueue(resp.vqueueExists);
      setOptIvr(resp.ivrExists);
      setOptSyncMsg(`반영 완료 (오류 ${resp.failedCount}건)`);
      appendLogs(resp.logs);
      notify('VQueue / IVR 옵션 반영 완료', resp.failedCount === 0 ? 'ok' : 'warn');
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setBusy(false);
    }
  };

  const copyText = async (txt: string, label: string) => {
    await navigator.clipboard.writeText(txt);
    notify(`${label} 클립보드 복사됨`, 'ok');
  };

  const handleOxeCheckCmd = async () => {
    setBusy(true);
    try {
      const res = await api.buildOxeCheckCmd(dnRaw, ctiRaw, parseInt(nodeNumber, 10) || 1);
      if (!res.ok) {
        appendLogs(['[OXE 검증 오류]', ...res.errors]);
        notify(res.errors[0] || '번호 검증 실패', 'err');
        return;
      }
      setOxeScript(res.command);
      setOxeModeLabel('OXE 검색 명령어 (mgr 조회)');
      setOxeOpen(true);
      await copyText(res.command, 'OXE 검색 명령');
      appendLogs([`[OXE 검색명령 생성] DN ${res.dnList.length}개, CTI ${res.ctiList.length}개`]);
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateOxe = async (mode: 'create' | 'delete', downloadSh = false) => {
    if (
      mode === 'delete' &&
      !window.confirm('OXE 삭제 스크립트를 생성하시겠습니까?\n(대상 PBX에 직접 붙여넣으면 내선/Login이 삭제됩니다.)')
    ) {
      return;
    }
    setBusy(true);
    try {
      const res = await api.generateOxe({
        mode,
        customerName: selectedCustomerName,
        dnRaw,
        ctiRaw,
        entityNo: entityNo.trim(),
        agentPg: agentPg.trim(),
        profileExt: profExt.trim(),
        profileLogin: profLogin.trim(),
        nodeNumber: parseInt(nodeNumber, 10) || 1,
        deliveryMode: downloadSh ? 'SAVE_SH' : 'COPY',
      });
      if (!res.ok) {
        appendLogs(['[OXE 생성 오류]', ...res.errors]);
        notify(res.errors[0] || '스크립트 생성 실패', 'err');
        return;
      }
      setOxeScript(res.script);
      setOxeModeLabel(
        mode === 'create'
          ? `OXE 생성 스크립트 (${res.lineCount}줄)`
          : `OXE 삭제 스크립트 (${res.lineCount}줄)`
      );
      setOxeOpen(true);
      appendLogs([res.message]);

      if (downloadSh) {
        const blob = new Blob([res.script + '\n'], { type: 'text/x-shellscript;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `oxe_${mode}_${selectedCustomerName || 'script'}.sh`;
        a.click();
        URL.revokeObjectURL(url);
        notify('.sh 파일 다운로드 완료', 'ok');
      } else {
        await copyText(res.script, mode === 'create' ? 'OXE 생성 스크립트' : 'OXE 삭제 스크립트');
      }
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setBusy(false);
    }
  };

  const dnCount = validation?.dn.items.length ?? 0;
  const ctiCount = validation?.cti.items.length ?? 0;
  const dnErrors = validation?.dn.errors ?? [];
  const ctiErrors = validation?.cti.errors ?? [];
  const hasAnyValidNum = (dnCount > 0 || ctiCount > 0) && dnErrors.length === 0 && ctiErrors.length === 0;

  const runBatchAction = async (kind: 'check' | 'create' | 'delete') => {
    if (!selectedCustomerName) return notify('센터를 선택하세요.', 'warn');
    if (dnErrors.length > 0 || ctiErrors.length > 0) {
      return notify('입력 번호 형식을 먼저 수정해 주세요.', 'warn');
    }
    if (dnCount === 0 && ctiCount === 0) {
      return notify('내선번호 또는 CTI 번호를 먼저 입력하세요.', 'warn');
    }

    if (kind === 'delete') {
      if (
        !window.confirm(
          `[${selectedCustomerName}] Genesys Config 객체를 삭제하시겠습니까?\n전화기 내선(DN/Place): ${dnCount}건 · 로그인(Login/ACD): ${ctiCount}건`
        )
      ) {
        return;
      }
    } else if (kind === 'create') {
      const total = dnCount + ctiCount;
      if (total > 50 && !window.confirm(`총 ${total}건을 Config에 생성하시겠습니까?`)) return;
    }

    setBusy(true);
    try {
      const payload = {
        customerName: selectedCustomerName,
        dnSpec: dnRaw,
        ctiSpec: ctiRaw,
        doAgentDn,
        doPlace,
        doAgentLogin,
        doAcdPosition,
        skipDuplicateCheck: skipDup,
      };
      if (kind === 'check') {
        const res = await api.checkBatch(payload);
        // Surface existing/conflicting rows at the top for instant visibility
        const sorted = [...res.findResults].sort((a, b) => (b.count > 0 ? 1 : 0) - (a.count > 0 ? 1 : 0));
        setFindResults(sorted);
        setActionResults([]);
        setActionMeta(null);
        setResultMode('check');
        setOnlyProblemRows(false);
        setConfigOpen(true);
        appendLogs(res.logs);
        const dupCnt = sorted.filter((x) => x.count > 0).length;
        notify(
          dupCnt > 0 ? `사전 점검: 기존 중복 ${dupCnt}건 발견` : `사전 점검 완료 (${sorted.length}건 모두 신규 가능)`,
          dupCnt > 0 ? 'warn' : 'ok'
        );
      } else if (kind === 'create') {
        const res = await api.createBatch(payload);
        setActionResults(res.results);
        setFindResults([]);
        setActionMeta({
          created: res.createdCount,
          deleted: res.deletedCount,
          skipped: res.skippedCount,
          failed: res.failedCount,
          elapsed: res.elapsedSeconds,
        });
        setActionVerb('생성');
        setResultMode('action');
        setOnlyProblemRows(false);
        setConfigOpen(true);
        appendLogs(res.logs);
        notify(
          `Config 생성 완료 (생성 ${res.createdCount}, 건너뜀 ${res.skippedCount}, 실패 ${res.failedCount})`,
          res.failedCount === 0 ? 'ok' : 'warn'
        );
      } else {
        const res = await api.deleteBatch(payload);
        setActionResults(res.results);
        setFindResults([]);
        setActionMeta({
          created: res.createdCount,
          deleted: res.deletedCount,
          skipped: res.skippedCount,
          failed: res.failedCount,
          elapsed: res.elapsedSeconds,
        });
        setActionVerb('삭제');
        setResultMode('action');
        setOnlyProblemRows(false);
        setConfigOpen(true);
        appendLogs(res.logs);
        notify(
          `Config 삭제 완료 (삭제 ${res.deletedCount}, 건너뜀 ${res.skippedCount}, 실패 ${res.failedCount})`,
          res.failedCount === 0 ? 'ok' : 'warn'
        );
      }
    } catch (e: any) {
      appendLogs([`[오류] ${e.message}`]);
      notify(e.message, 'err');
    } finally {
      setBusy(false);
    }
  };

  // Plain-language explanation of what Config will create for the current input
  const configAutoSummary = useMemo(() => {
    if (dnCount === 0 && ctiCount === 0) {
      return '위에서 번호를 입력하면 필요한 Genesys Config 항목(내선·Place·Login·ACD)을 자동으로 구성합니다.';
    }
    const parts: string[] = [];
    if (dnCount > 0) {
      const dnTargets = [doAgentDn && 'Agent DN', doPlace && 'Place'].filter(Boolean).join(' · ');
      if (dnTargets) parts.push(`내선 ${dnCount}개(${dnTargets})`);
    }
    if (ctiCount > 0) {
      const ctiTargets = [doAgentLogin && 'Agent Login', doAcdPosition && 'ACD Position']
        .filter(Boolean)
        .join(' · ');
      if (ctiTargets) parts.push(`CTI ${ctiCount}개(${ctiTargets})`);
    }
    return parts.length > 0
      ? `${parts.join(' + ')} 항목을 대상으로 중복 확인 및 생성이 준비되었습니다.`
      : '생성할 세부 항목이 모두 꺼져 있습니다. 아래 세부 항목 설정에서 최소 1개 이상 선택하세요.';
  }, [dnCount, ctiCount, doAgentDn, doPlace, doAgentLogin, doAcdPosition]);

  const checkConflictCount = useMemo(
    () => findResults.filter((r) => r.count > 0).length,
    [findResults]
  );

  const visibleFindRows = useMemo(
    () => (onlyProblemRows ? findResults.filter((r) => r.count > 0) : findResults),
    [findResults, onlyProblemRows]
  );

  const visibleActionRows = useMemo(() => {
    if (!onlyProblemRows) return actionResults;
    return actionResults.filter((r) => {
      const u = (r.status || '').toUpperCase();
      return u === 'FAILED' || u === 'ERROR' || u === 'SKIPPED';
    });
  }, [actionResults, onlyProblemRows]);

  const selectedPreset = useMemo(() => {
    const idx = parseInt(presetIdx, 10);
    return selectedCustomer?.oxePresets?.[idx] || selectedCustomer?.oxePresets?.[0] || null;
  }, [selectedCustomer, presetIdx]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      {/* Slim Clean Sub-Header */}
      <div className="sub-header">
        <div className="block-title-group">
          <span className="block-accent" />
          <span className="block-title">내선 · CTI</span>

          <select
            className="select sm"
            style={{ width: 220 }}
            value={selectedCustomerName}
            onChange={(e) => setSelectedCustomerName(e.target.value)}
            disabled={allowedCustomers.length <= 1 && Boolean(selectedCustomerName)}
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

          {selectedCustomer && (
            <button
              type="button"
              className={`btn xs ${showCenterPaths ? 'primary' : ''}`}
              onClick={() => setShowCenterPaths((v) => !v)}
              title="센터의 Genesys Config 저장 폴더 및 VQueue / IVR 옵션 확인"
            >
              <FolderCog size={12} />
              <span>센터 폴더 · 옵션</span>
              {showCenterPaths ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
            </button>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {selectedCustomer && (entityNo || agentPg) && (
            <span className="block-subtitle mono">
              Entity {entityNo || '-'} · Agent PG {agentPg || '-'}
            </span>
          )}
          {!canWrite && <span className="pill warn">조회/OXE 전용</span>}
        </div>
      </div>

      {/* Main Content Area */}
      <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: 14 }}>
        {!selectedCustomer ? (
          /* Step 0: Friendly Center Picker */
          <div className="card" style={{ maxWidth: 880, margin: '18px auto', padding: 20 }}>
            <div className="block-header" style={{ marginBottom: 12 }}>
              <div className="block-title-group">
                <Building2 size={16} style={{ color: 'var(--primary)' }} />
                <span className="block-title">어느 센터의 내선 · CTI 번호를 생성하시겠습니까?</span>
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
          /* Centered Progressive Disclosure Workflow */
          <div className="ag-accordion-stack" style={{ maxWidth: 1080 }}>
            {/* Inline Center Paths & Options Drawer (Progressive Disclosure: Hidden unless clicked) */}
            {showCenterPaths && (
              <div className="card" style={{ background: 'var(--surface-alt)', padding: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                  <span style={{ fontSize: 12.5, fontWeight: 700 }}>
                    {selectedCustomer.name} — Genesys Config 저장 경로 및 옵션
                  </span>
                  <button type="button" className="btn xs" onClick={() => setShowCenterPaths(false)}>
                    <X size={11} /> 닫기
                  </button>
                </div>

                <div className="mono" style={{ fontSize: 11.5, color: 'var(--muted)', lineHeight: 1.55 }}>
                  <div>• Agent Login 폴더: {(selectedCustomer.agentLogin || []).join(' > ') || '-'}</div>
                  <div>• ACD Position 폴더: {(selectedCustomer.acdPosition || []).join(' > ') || '-'}</div>
                  <div>• Agent DN 폴더: {(selectedCustomer.agentDn || []).join(' > ') || '-'}</div>
                  <div>• Place 폴더: {(selectedCustomer.place || []).join(' > ') || '-'}</div>
                </div>
                {selectedCustomer.note && (
                  <div style={{ color: 'var(--warn-fg)', fontSize: 11.5, marginTop: 4 }}>{selectedCustomer.note}</div>
                )}

                <div
                  style={{
                    marginTop: 10,
                    paddingTop: 8,
                    borderTop: '1px solid var(--border)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: 8,
                    fontSize: 12,
                  }}
                >
                  <div style={{ display: 'flex', gap: 14 }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                      <input type="checkbox" checked={optVQueue} onChange={(e) => setOptVQueue(e.target.checked)} />
                      VQueue 사용
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                      <input type="checkbox" checked={optIvr} onChange={(e) => setOptIvr(e.target.checked)} />
                      IVR (Place Group)
                    </label>
                  </div>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <span style={{ fontSize: 11, color: 'var(--muted)' }}>{optSyncMsg}</span>
                    <button type="button" className="btn xs" disabled={busy} onClick={handleCheckCenterOpts}>
                      Config 실조회
                    </button>
                    {canWrite && (
                      <button type="button" className="btn xs primary" disabled={busy} onClick={handleApplyCenterOpts}>
                        옵션 적용
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* STEP 1: Number Input Card (Always Visible, Self-Explanatory) */}
            <div className="card" style={{ padding: 14 }}>
              <div className="block-header" style={{ marginBottom: 10 }}>
                <div className="block-title-group">
                  <span className="block-accent" />
                  <span className="block-title">1. 번호 입력</span>
                  <span className="block-subtitle">생성하거나 확인할 5자리 번호를 입력하세요</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  {selectedPreset && (selectedPreset.dnRange || selectedPreset.ctiRange) && (
                    <button
                      type="button"
                      className="btn xs"
                      onClick={fillPresetRanges}
                      title="선번장 기준 센터의 기존 번호 대역을 참고용으로 입력란에 채웁니다"
                    >
                      센터 예시 대역 채우기
                    </button>
                  )}
                  {(dnRaw.trim() || ctiRaw.trim()) && (
                    <button
                      type="button"
                      className="btn xs"
                      onClick={() => {
                        setDnRaw('');
                        setCtiRaw('');
                        setValidation(null);
                      }}
                    >
                      지우기
                    </button>
                  )}
                </div>
              </div>

              <div className="ag-split-grid">
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 5 }}>
                    <div>
                      <strong style={{ fontSize: 12.5 }}>전화기 내선번호 (3xxxx)</strong>
                      <span style={{ fontSize: 11, color: 'var(--muted)', marginLeft: 6 }}>
                        내선 · Place 생성용
                      </span>
                    </div>
                    <div style={{ display: 'flex', gap: 4 }}>
                      {dnCount > 0 && <span className="pill ok mono">{dnCount}건</span>}
                      {dnErrors.length > 0 && <span className="pill err">형식 오류 {dnErrors.length}</span>}
                    </div>
                  </div>
                  <textarea
                    className="textarea mono"
                    rows={3}
                    value={dnRaw}
                    onChange={(e) => setDnRaw(e.target.value)}
                    placeholder={'예: 39950~39955 또는 39950, 39951\n공백, 줄바꿈, 쉼표 구분 (둘 중 하나만 입력 가능)'}
                  />
                  {dnErrors.length > 0 && (
                    <div style={{ fontSize: 11.5, color: 'var(--err-fg)', marginTop: 4 }}>
                      {dnErrors.slice(0, 2).join(' / ')}
                    </div>
                  )}
                </div>

                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 5 }}>
                    <div>
                      <strong style={{ fontSize: 12.5 }}>CTI 로그인 ID (7xxxx)</strong>
                      <span style={{ fontSize: 11, color: 'var(--muted)', marginLeft: 6 }}>
                        Agent Login · ACD 큐 생성용
                      </span>
                    </div>
                    <div style={{ display: 'flex', gap: 4 }}>
                      {ctiCount > 0 && <span className="pill ok mono">{ctiCount}건</span>}
                      {ctiErrors.length > 0 && <span className="pill err">형식 오류 {ctiErrors.length}</span>}
                    </div>
                  </div>
                  <textarea
                    className="textarea mono"
                    rows={3}
                    value={ctiRaw}
                    onChange={(e) => setCtiRaw(e.target.value)}
                    placeholder={'예: 79950~79955 또는 79950, 79951\n공백, 줄바꿈, 쉼표 구분 (둘 중 하나만 입력 가능)'}
                  />
                  {ctiErrors.length > 0 && (
                    <div style={{ fontSize: 11.5, color: 'var(--err-fg)', marginTop: 4 }}>
                      {ctiErrors.slice(0, 2).join(' / ')}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* STEP 2: Genesys Config Inline Card (Simple Primary Flow + Expandable Advanced/Results) */}
            <div className={`card ag-card ${configOpen ? 'is-expanded' : ''}`}>
              <div className="ag-card-header" onClick={() => setConfigOpen((v) => !v)}>
                <div className="ag-card-head-left">
                  <span className="ag-chevron">
                    {configOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                  </span>
                  <span className="ag-group-name">2. Genesys Config 자동 반영</span>
                  {resultMode === 'check' && (
                    <span className={`pill ${checkConflictCount > 0 ? 'warn' : 'ok'}`}>
                      사전 점검: {checkConflictCount > 0 ? `중복 ${checkConflictCount}건` : '모두 신규 가능'}
                    </span>
                  )}
                  {resultMode === 'action' && actionMeta && (
                    <span className={`pill ${actionMeta.failed > 0 ? 'err' : 'ok'}`}>
                      {actionVerb} 완료: {actionVerb === '생성' ? actionMeta.created : actionMeta.deleted}건
                    </span>
                  )}
                </div>
                <div className="ag-card-head-right">
                  <span className="block-subtitle">내선·Place + Login·ACD 일괄 처리</span>
                </div>
              </div>

              {configOpen && (
                <div className="ag-card-body">
                  <div className="prov-action-row">
                    <div style={{ fontSize: 12.5, color: 'var(--text)' }}>{configAutoSummary}</div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="btn"
                        disabled={busy || !hasAnyValidNum}
                        onClick={() => runBatchAction('check')}
                      >
                        <CheckSquare size={13} /> 1. 중복 확인 (안전 점검)
                      </button>

                      {canWrite && (
                        <button
                          type="button"
                          className="btn primary"
                          disabled={busy || !hasAnyValidNum}
                          onClick={() => runBatchAction('create')}
                        >
                          <Play size={13} /> 2. Config 바로 생성
                        </button>
                      )}

                      <button
                        type="button"
                        className="btn sm"
                        onClick={() => setShowConfigAdvanced((v) => !v)}
                        title="특정 Config 항목만 선택하거나 기존 번호를 삭제할 때 사용"
                      >
                        {showConfigAdvanced ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                        세부 항목 선택 · 삭제
                      </button>
                    </div>
                  </div>

                  {/* Progressive Disclosure: Object Checkboxes & Destructive Delete tucked safely inside */}
                  {showConfigAdvanced && (
                    <div className="prov-adv-tray">
                      <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center' }}>
                        <strong style={{ fontSize: 12, color: 'var(--muted)' }}>처리 항목:</strong>
                        <label className="ag-toggle-check">
                          <input type="checkbox" checked={doAgentDn} onChange={(e) => setDoAgentDn(e.target.checked)} />
                          Agent DN (내선)
                        </label>
                        <label className="ag-toggle-check">
                          <input type="checkbox" checked={doPlace} onChange={(e) => setDoPlace(e.target.checked)} />
                          Place (단말)
                        </label>
                        <label className="ag-toggle-check">
                          <input type="checkbox" checked={doAgentLogin} onChange={(e) => setDoAgentLogin(e.target.checked)} />
                          Agent Login
                        </label>
                        <label className="ag-toggle-check">
                          <input type="checkbox" checked={doAcdPosition} onChange={(e) => setDoAcdPosition(e.target.checked)} />
                          ACD Position
                        </label>
                        <label className="ag-toggle-check" style={{ color: 'var(--muted)' }}>
                          <input type="checkbox" checked={skipDup} onChange={(e) => setSkipDup(e.target.checked)} />
                          중복체크 건너뛰기
                        </label>
                      </div>

                      {canWrite && (
                        <button
                          type="button"
                          className="btn sm danger"
                          disabled={busy || !hasAnyValidNum}
                          onClick={() => runBatchAction('delete')}
                        >
                          <Trash2 size={12} /> 선택 항목 Config 삭제
                        </button>
                      )}
                    </div>
                  )}

                  {/* Progressive Disclosure: Inline Results Table (Shown ONLY after Check / Create / Delete) */}
                  {resultMode !== 'none' && (
                    <div className="card" style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          {resultMode === 'check' ? (
                            <>
                              <strong style={{ fontSize: 12.5 }}>중복 확인 결과 ({findResults.length}건)</strong>
                              <span className={`pill ${checkConflictCount > 0 ? 'warn' : 'ok'}`}>
                                {checkConflictCount > 0
                                  ? `기존 존재 ${checkConflictCount}건 · 신규 가능 ${findResults.length - checkConflictCount}건`
                                  : '모두 미사용 · 바로 생성 가능'}
                              </span>
                            </>
                          ) : (
                            <>
                              <strong style={{ fontSize: 12.5 }}>
                                Config {actionVerb} 결과 ({actionResults.length}건)
                              </strong>
                              {actionMeta && (
                                <span className={`pill ${actionMeta.failed > 0 ? 'err' : 'ok'}`}>
                                  {actionVerb === '생성' ? `생성 ${actionMeta.created}` : `삭제 ${actionMeta.deleted}`} · 건너뜀 {actionMeta.skipped} · 실패 {actionMeta.failed} ({actionMeta.elapsed}초)
                                </span>
                              )}
                            </>
                          )}
                        </div>

                        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                          <label className="ag-toggle-check">
                            <input
                              type="checkbox"
                              checked={onlyProblemRows}
                              onChange={(e) => setOnlyProblemRows(e.target.checked)}
                            />
                            <span>{resultMode === 'check' ? '중복 항목만 보기' : '건너뜀·실패만 보기'}</span>
                          </label>
                          {logs.length > 0 && (
                            <button
                              type="button"
                              className={`btn xs ${showLogsDrawer ? 'primary' : ''}`}
                              onClick={() => setShowLogsDrawer((v) => !v)}
                            >
                              <Terminal size={11} /> 실행 로그 ({logs.length})
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn xs"
                            onClick={() => setResultMode('none')}
                            title="결과 패널 접기"
                          >
                            <X size={11} />
                          </button>
                        </div>
                      </div>

                      <div className="table-wrap" style={{ maxHeight: 280 }}>
                        {resultMode === 'check' ? (
                          <table className="data-table">
                            <thead>
                              <tr>
                                <th>구분</th>
                                <th>번호 / 이름</th>
                                <th>상태</th>
                                <th>기존 Config 위치</th>
                              </tr>
                            </thead>
                            <tbody>
                              {visibleFindRows.length === 0 ? (
                                <tr>
                                  <td colSpan={4} style={{ textAlign: 'center', color: 'var(--muted)', padding: 16 }}>
                                    표시할 항목이 없습니다.
                                  </td>
                                </tr>
                              ) : (
                                visibleFindRows.map((r, i) => (
                                  <tr key={i}>
                                    <td>{r.category}</td>
                                    <td className="mono" style={{ fontWeight: 700 }}>{r.name}</td>
                                    <td>
                                      <span className={`pill ${r.count > 0 ? 'warn' : 'ok'}`}>
                                        {r.count > 0 ? `이미 존재 (${r.count})` : '신규 가능'}
                                      </span>
                                    </td>
                                    <td className="mono" style={{ fontSize: 11 }}>
                                      {r.matches && r.matches.length > 0 ? r.matches.join(' | ') : '-'}
                                    </td>
                                  </tr>
                                ))
                              )}
                            </tbody>
                          </table>
                        ) : (
                          <table className="data-table">
                            <thead>
                              <tr>
                                <th>구분</th>
                                <th>이름 / 번호</th>
                                <th>결과</th>
                                <th>DBID</th>
                                <th>Config 경로</th>
                                <th>상세</th>
                              </tr>
                            </thead>
                            <tbody>
                              {visibleActionRows.length === 0 ? (
                                <tr>
                                  <td colSpan={6} style={{ textAlign: 'center', color: 'var(--muted)', padding: 16 }}>
                                    표시할 항목이 없습니다.
                                  </td>
                                </tr>
                              ) : (
                                visibleActionRows.map((r, i) => {
                                  const badge = normalizeStatusBadge(r.status);
                                  return (
                                    <tr key={i}>
                                      <td>{r.category}</td>
                                      <td className="mono" style={{ fontWeight: 700 }}>{r.name}</td>
                                      <td>
                                        <span className={`pill ${badge.cls}`}>{badge.label}</span>
                                      </td>
                                      <td className="mono">{r.dbid || '-'}</td>
                                      <td className="mono" style={{ fontSize: 11 }}>{r.path}</td>
                                      <td style={{ fontSize: 11.5 }}>{r.detail || '-'}</td>
                                    </tr>
                                  );
                                })
                              )}
                            </tbody>
                          </table>
                        )}
                      </div>

                      {showLogsDrawer && logs.length > 0 && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <span style={{ fontSize: 11.5, color: 'var(--muted)', fontWeight: 600 }}>상세 실행 로그</span>
                            <button type="button" className="btn xs" onClick={() => copyText(logs.join('\n'), '실행 로그')}>
                              <Copy size={11} /> 로그 복사
                            </button>
                          </div>
                          <div className="console-box" style={{ maxHeight: 160 }}>
                            {logs.join('\n')}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* STEP 3: Alcatel OXE (PBX) Inline Accordion (Collapsed by default for clean focus) */}
            <div className={`card ag-card ${oxeOpen ? 'is-expanded' : ''}`}>
              <div className="ag-card-header" onClick={() => setOxeOpen((v) => !v)}>
                <div className="ag-card-head-left">
                  <span className="ag-chevron">
                    {oxeOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                  </span>
                  <span className="block-accent oxe" style={{ height: 13 }} />
                  <span className="ag-group-name">3. PBX (Alcatel OXE) 명령어 · 스크립트 생성</span>
                  {selectedPreset?.label && <span className="chip">{selectedPreset.label}</span>}
                </div>
                <div className="ag-card-head-right">
                  <span className="block-subtitle mono">
                    Entity {entityNo || '미입력'} · Agent PG {agentPg || '미입력'} · Node {nodeNumber}
                  </span>
                </div>
              </div>

              {oxeOpen && (
                <div className="ag-card-body">
                  <div style={{ display: 'grid', gridTemplateColumns: '1.6fr 0.7fr 0.7fr 0.8fr 0.8fr 0.55fr', gap: 8 }}>
                    <div>
                      <label className="field-label">센터 OXE 프리셋</label>
                      <select
                        className="select sm"
                        value={presetIdx}
                        onChange={(e) => applyPreset(e.target.value)}
                      >
                        <option value="">-- 직접 입력 / 프리셋 선택 --</option>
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
                      <label className="field-label">기준 Profile 내선</label>
                      <input className="input sm mono" value={profExt} onChange={(e) => setProfExt(e.target.value)} />
                    </div>
                    <div>
                      <label className="field-label">기준 Profile Login</label>
                      <input className="input sm mono" value={profLogin} onChange={(e) => setProfLogin(e.target.value)} />
                    </div>
                    <div>
                      <label className="field-label">Node</label>
                      <input className="input sm mono" value={nodeNumber} onChange={(e) => setNodeNumber(e.target.value)} />
                    </div>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      <button type="button" className="btn sm" disabled={busy || !hasAnyValidNum} onClick={handleOxeCheckCmd}>
                        <Search size={12} /> OXE 조회 명령 복사
                      </button>
                      <button
                        type="button"
                        className="btn sm oxe"
                        disabled={busy || !hasAnyValidNum}
                        onClick={() => handleGenerateOxe('create', false)}
                      >
                        <FileCode2 size={12} /> 생성 스크립트 복사
                      </button>
                      <button
                        type="button"
                        className="btn sm"
                        disabled={busy || !hasAnyValidNum}
                        onClick={() => handleGenerateOxe('create', true)}
                      >
                        <Download size={12} /> .sh 저장
                      </button>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      {showOxeDelete ? (
                        <button
                          type="button"
                          className="btn sm danger"
                          disabled={busy || !hasAnyValidNum}
                          onClick={() => handleGenerateOxe('delete', false)}
                        >
                          <Trash2 size={12} /> 삭제 스크립트 생성·복사
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn xs"
                          onClick={() => setShowOxeDelete(true)}
                        >
                          ▸ 삭제 스크립트
                        </button>
                      )}
                    </div>
                  </div>

                  {oxeScript && (
                    <div className="card" style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontSize: 12, fontWeight: 700 }}>
                          {oxeModeLabel}
                        </span>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button type="button" className="btn xs oxe" onClick={() => copyText(oxeScript, 'OXE 스크립트')}>
                            <Copy size={11} /> 복사
                          </button>
                          <button type="button" className="btn xs" onClick={() => setOxeScript('')}>
                            <X size={11} /> 닫기
                          </button>
                        </div>
                      </div>
                      <textarea
                        className="console-box"
                        rows={10}
                        style={{ width: '100%', resize: 'vertical' }}
                        readOnly
                        value={oxeScript}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
