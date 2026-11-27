import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileCode2,
  Play,
  Search,
  Trash2,
} from 'lucide-react';
import { api } from '../api/client';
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

export const ProvisionPage: React.FC<Props> = ({ customers, prefill, canWrite = true }) => {
  const { notify } = useToast();

  // Customer selection
  const [custSearch, setCustSearch] = useState('');
  const [selectedCustomerName, setSelectedCustomerName] = useState('');
  const [showPaths, setShowPaths] = useState(false);

  // VQueue / IVR per-customer toggles
  const [optVQueue, setOptVQueue] = useState(false);
  const [optIvr, setOptIvr] = useState(false);
  const [optSyncMsg, setOptSyncMsg] = useState('센터 미선택');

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

  // Config checkboxes
  const [doAgentDn, setDoAgentDn] = useState(true);
  const [doPlace, setDoPlace] = useState(true);
  const [doAgentLogin, setDoAgentLogin] = useState(true);
  const [doAcdPosition, setDoAcdPosition] = useState(true);
  const [skipDup, setSkipDup] = useState(false);

  // Right pane state
  const [rightTab, setRightTab] = useState<'results' | 'oxe'>('results');
  const [findResults, setFindResults] = useState<CmFindResultItem[]>([]);
  const [actionResults, setActionResults] = useState<BatchActionItemResult[]>([]);
  const [oxeScript, setOxeScript] = useState('');
  const [oxeModeLabel, setOxeModeLabel] = useState('');
  const [logs, setLogs] = useState<string[]>([
    '센터를 선택한 뒤 내선번호·CTI ID를 입력하여 OXE 스크립트 생성 또는 Genesys Config 작업을 실행하세요.',
  ]);
  const [busy, setBusy] = useState(false);

  const filteredCustomers = useMemo(() => {
    const q = custSearch.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.floor || '').toLowerCase().includes(q)
    );
  }, [customers, custSearch]);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.name === selectedCustomerName) || null,
    [customers, selectedCustomerName]
  );

  // Apply external prefill (e.g. from DialPlan)
  useEffect(() => {
    if (!prefill) return;
    if (prefill.customerName) setSelectedCustomerName(prefill.customerName);
    if (prefill.dnSpec !== undefined) setDnRaw(prefill.dnSpec);
    if (prefill.ctiSpec !== undefined) setCtiRaw(prefill.ctiSpec);
    if (prefill.entityNo !== undefined) setEntityNo(prefill.entityNo);
    if (prefill.agentPg !== undefined) setAgentPg(prefill.agentPg);
  }, [prefill]);

  // Sync customer defaults on customer change
  useEffect(() => {
    if (!selectedCustomer) {
      setOptSyncMsg('센터 미선택');
      setPresetIdx('');
      return;
    }
    setOptVQueue(Boolean(selectedCustomer.useVQueue));
    setOptIvr(Boolean(selectedCustomer.useIvr));
    setOptSyncMsg('카탈로그 기준 로드');
    if (selectedCustomer.oxePresets && selectedCustomer.oxePresets.length > 0) {
      setPresetIdx('0');
      const p = selectedCustomer.oxePresets[0];
      if (p.entityNo) setEntityNo(p.entityNo);
      if (p.agentPg) setAgentPg(p.agentPg);
      if (p.sampleExt) setProfExt(p.sampleExt);
      if (p.sampleLoginId) setProfLogin(p.sampleLoginId);
    } else {
      setPresetIdx('');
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
    const p = selectedCustomer?.oxePresets?.[idx];
    if (!p) return;
    if (p.dnRange) setDnRaw(p.dnRange);
    if (p.ctiRange) setCtiRaw(p.ctiRange);
    notify('프리셋 대역(DN/CTI)이 입력란에 채워졌습니다.', 'info');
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
      setOptSyncMsg(`적용 완료 (오류 ${resp.failedCount}건)`);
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
      setRightTab('oxe');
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
      setRightTab('oxe');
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

  const runBatchAction = async (kind: 'check' | 'create' | 'delete') => {
    if (!selectedCustomerName) return notify('센터(고객사)를 선택하세요.', 'warn');
    if (kind === 'delete') {
      const dnCnt = validation?.dn.items.length || 0;
      const ctiCnt = validation?.cti.items.length || 0;
      if (
        !window.confirm(
          `[${selectedCustomerName}] Genesys Config 객체를 삭제하시겠습니까?\n내선/Place 대상: ${dnCnt}건 · Login/ACD 대상: ${ctiCnt}건`
        )
      ) {
        return;
      }
    } else if (kind === 'create') {
      const total = (validation?.dn.items.length || 0) + (validation?.cti.items.length || 0);
      if (total > 50 && !window.confirm(`대량 생성 (${total}건)을 진행하시겠습니까?`)) return;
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
        setFindResults(res.findResults);
        setActionResults([]);
        setRightTab('results');
        appendLogs(res.logs);
        notify('Config 사전 점검 완료', res.foldersOk ? 'ok' : 'warn');
      } else if (kind === 'create') {
        const res = await api.createBatch(payload);
        setActionResults(res.results);
        setFindResults([]);
        setRightTab('results');
        appendLogs(res.logs);
        notify(
          `Config 생성 완료 (생성 ${res.createdCount}, 스킵 ${res.skippedCount}, 실패 ${res.failedCount})`,
          res.failedCount === 0 ? 'ok' : 'warn'
        );
      } else {
        const res = await api.deleteBatch(payload);
        setActionResults(res.results);
        setFindResults([]);
        setRightTab('results');
        appendLogs(res.logs);
        notify(
          `Config 삭제 완료 (삭제 ${res.deletedCount}, 스킵 ${res.skippedCount}, 실패 ${res.failedCount})`,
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

  const dnCount = validation?.dn.items.length ?? 0;
  const ctiCount = validation?.cti.items.length ?? 0;
  const dnErrors = validation?.dn.errors ?? [];
  const ctiErrors = validation?.cti.errors ?? [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      <div className="sub-header">
        <div className="block-title-group">
          <span className="block-accent" />
          <span className="block-title">내선 · CTI 프로비저닝</span>
          <span className="block-subtitle">
            Alcatel OXE 스크립트 생성/검증 및 Genesys Config (DN · Place · AgentLogin · ACDPosition) 일괄 처리
          </span>
        </div>
      </div>

      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: 'grid',
          gridTemplateColumns: '520px 1fr',
          gap: 12,
          padding: 12,
          overflow: 'hidden',
        }}
      >
        {/* LEFT COLUMN: 4 BLOCKS */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, overflow: 'auto', paddingRight: 2 }}>
          {/* BLOCK 1: 센터 선택 */}
          <div className="card">
            <div className="block-header">
              <div className="block-title-group">
                <span className="block-accent" />
                <span className="block-title">센터 선택</span>
              </div>
              <button className="btn xs" onClick={() => setShowPaths((v) => !v)}>
                {showPaths ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                Config 경로 · 옵션
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1.5fr 1fr', gap: 8 }}>
              <select
                className="select"
                value={selectedCustomerName}
                onChange={(e) => setSelectedCustomerName(e.target.value)}
              >
                <option value="">-- 고객사 / 센터 선택 ({filteredCustomers.length}개) --</option>
                {filteredCustomers.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.floor ? `[${c.floor}] ` : ''}
                    {c.name}
                  </option>
                ))}
              </select>
              <div style={{ position: 'relative' }}>
                <Search
                  size={13}
                  style={{ position: 'absolute', left: 9, top: 9, color: 'var(--muted)' }}
                />
                <input
                  className="input"
                  style={{ paddingLeft: 28 }}
                  value={custSearch}
                  onChange={(e) => setCustSearch(e.target.value)}
                  placeholder="센터 검색..."
                />
              </div>
            </div>

            {showPaths && selectedCustomer && (
              <div
                style={{
                  marginTop: 10,
                  padding: 9,
                  borderRadius: 6,
                  background: 'var(--surface-alt)',
                  border: '1px solid var(--border)',
                  fontSize: 11.5,
                }}
              >
                <div className="mono" style={{ color: 'var(--muted)', lineHeight: 1.5 }}>
                  <div>Login: {(selectedCustomer.agentLogin || []).join(' > ')}</div>
                  <div>ACD:   {(selectedCustomer.acdPosition || []).join(' > ')}</div>
                  <div>DN:    {(selectedCustomer.agentDn || []).join(' > ')}</div>
                  <div>Place: {(selectedCustomer.place || []).join(' > ')}</div>
                </div>
                {selectedCustomer.note && (
                  <div style={{ color: 'var(--warn-fg)', marginTop: 4 }}>{selectedCustomer.note}</div>
                )}

                <div
                  style={{
                    marginTop: 8,
                    paddingTop: 8,
                    borderTop: '1px solid var(--border)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: 6,
                  }}
                >
                  <div style={{ display: 'flex', gap: 12 }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={optVQueue}
                        onChange={(e) => setOptVQueue(e.target.checked)}
                      />
                      VQueue 사용
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={optIvr}
                        onChange={(e) => setOptIvr(e.target.checked)}
                      />
                      IVR (Place Group)
                    </label>
                  </div>
                  <div style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
                    <span style={{ fontSize: 11, color: 'var(--muted)' }}>{optSyncMsg}</span>
                    <button className="btn xs" disabled={busy} onClick={handleCheckCenterOpts}>
                      상태 조회
                    </button>
                    {canWrite && (
                      <button className="btn xs primary" disabled={busy} onClick={handleApplyCenterOpts}>
                        적용하기
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* BLOCK 2: 내선 / CTI 입력 */}
          <div className="card">
            <div className="block-header">
              <div className="block-title-group">
                <span className="block-accent" />
                <span className="block-title">내선 / 로그인ID 입력</span>
              </div>
              <span className="chip">
                내선 {dnCount}건 · CTI {ctiCount}건
              </span>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                  <span className="chip">내선번호 (3xxxx)</span>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>{dnCount}건</span>
                    {dnErrors.length > 0 && (
                      <span className="pill err">오류 {dnErrors.length}</span>
                    )}
                  </div>
                </div>
                <textarea
                  className="textarea mono"
                  rows={3}
                  value={dnRaw}
                  onChange={(e) => setDnRaw(e.target.value)}
                  placeholder={'예: 39950~39955\n공백, 줄바꿈, 쉼표 구분'}
                />
                {dnErrors.length > 0 && (
                  <div style={{ fontSize: 11, color: 'var(--err-fg)', marginTop: 3 }}>
                    {dnErrors.slice(0, 2).join(' / ')}
                  </div>
                )}
              </div>

              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                  <span className="chip">CTI (7xxxx)</span>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>{ctiCount}건</span>
                    {ctiErrors.length > 0 && (
                      <span className="pill err">오류 {ctiErrors.length}</span>
                    )}
                  </div>
                </div>
                <textarea
                  className="textarea mono"
                  rows={3}
                  value={ctiRaw}
                  onChange={(e) => setCtiRaw(e.target.value)}
                  placeholder={'예: 79950~79955\n공백, 줄바꿈, 쉼표 구분'}
                />
                {ctiErrors.length > 0 && (
                  <div style={{ fontSize: 11, color: 'var(--err-fg)', marginTop: 3 }}>
                    {ctiErrors.slice(0, 2).join(' / ')}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* BLOCK 3: PBX (OXE) */}
          <div className="card">
            <div className="block-header">
              <div className="block-title-group">
                <span className="block-accent oxe" />
                <span className="block-title">PBX (Alcatel OXE)</span>
                <span className="block-subtitle">입력 번호 기준</span>
              </div>
              {presetIdx !== '' && selectedCustomer?.oxePresets?.[parseInt(presetIdx, 10)] && (
                <button className="btn xs" onClick={fillPresetRanges}>
                  프리셋 대역 채우기
                </button>
              )}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1.8fr 0.7fr 0.7fr', gap: 8, marginBottom: 8 }}>
              <div>
                <label className="field-label">Preset</label>
                <select
                  className="select sm"
                  value={presetIdx}
                  onChange={(e) => applyPreset(e.target.value)}
                >
                  <option value="">-- 직접 입력 / 프리셋 선택 --</option>
                  {(selectedCustomer?.oxePresets || []).map((p, idx) => (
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
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 0.6fr', gap: 8, marginBottom: 10 }}>
              <div>
                <label className="field-label">기준 Profile 내선</label>
                <input className="input sm mono" value={profExt} onChange={(e) => setProfExt(e.target.value)} />
              </div>
              <div>
                <label className="field-label">기준 Profile Login</label>
                <input className="input sm mono" value={profLogin} onChange={(e) => setProfLogin(e.target.value)} />
              </div>
              <div>
                <label className="field-label">Node 번호</label>
                <input className="input sm mono" value={nodeNumber} onChange={(e) => setNodeNumber(e.target.value)} />
              </div>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              <button className="btn sm" disabled={busy} onClick={handleOxeCheckCmd}>
                <Search size={12} /> 내선/CTI 검색 명령
              </button>
              <button className="btn sm oxe" disabled={busy} onClick={() => handleGenerateOxe('create', false)}>
                <FileCode2 size={12} /> 생성 스크립트 생성·복사
              </button>
              <button className="btn sm danger" disabled={busy} onClick={() => handleGenerateOxe('delete', false)}>
                <Trash2 size={12} /> 삭제 스크립트 생성·복사
              </button>
              <button className="btn sm" disabled={busy} onClick={() => handleGenerateOxe('create', true)}>
                <Download size={12} /> .sh 저장
              </button>
            </div>
          </div>

          {/* BLOCK 4: Genesys Config */}
          <div className="card">
            <div className="block-header">
              <div className="block-title-group">
                <span className="block-accent" />
                <span className="block-title">Genesys Config</span>
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11.5, color: 'var(--muted)', cursor: 'pointer' }}>
                <input type="checkbox" checked={skipDup} onChange={(e) => setSkipDup(e.target.checked)} />
                중복체크 건너뛰기
              </label>
            </div>

            <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginBottom: 10, fontSize: 12 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                <input type="checkbox" checked={doAgentDn} onChange={(e) => setDoAgentDn(e.target.checked)} />
                Agent DN
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                <input type="checkbox" checked={doPlace} onChange={(e) => setDoPlace(e.target.checked)} />
                Place
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                <input type="checkbox" checked={doAgentLogin} onChange={(e) => setDoAgentLogin(e.target.checked)} />
                Agent Login
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                <input type="checkbox" checked={doAcdPosition} onChange={(e) => setDoAcdPosition(e.target.checked)} />
                ACD Position
              </label>
            </div>

            <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
              <button className="btn" disabled={busy} onClick={() => runBatchAction('check')}>
                <CheckSquare size={13} /> Config 사전 검색
              </button>
              {canWrite ? (
                <>
                  <button className="btn primary" disabled={busy} onClick={() => runBatchAction('create')}>
                    <Play size={13} /> Config 생성
                  </button>
                  <button className="btn danger" disabled={busy} onClick={() => runBatchAction('delete')}>
                    <Trash2 size={13} /> Config 삭제
                  </button>
                </>
              ) : (
                <span className="pill warn">조회/OXE 전용 권한 (Config 쓰기 잠금)</span>
              )}
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: RESULT TABLE / OXE SCRIPT + CONSOLE LOG */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minHeight: 0 }}>
          <div className="card" style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
            <div className="block-header">
              <div className="segmented">
                <button
                  className={`segmented-btn ${rightTab === 'results' ? 'active' : ''}`}
                  onClick={() => setRightTab('results')}
                >
                  Config 결과 표 ({actionResults.length > 0 ? actionResults.length : findResults.length})
                </button>
                <button
                  className={`segmented-btn ${rightTab === 'oxe' ? 'active' : ''}`}
                  onClick={() => setRightTab('oxe')}
                >
                  OXE 스크립트 미리보기
                </button>
              </div>
              {rightTab === 'oxe' && oxeScript && (
                <button className="btn xs oxe" onClick={() => copyText(oxeScript, 'OXE 스크립트')}>
                  <Copy size={11} /> 스크립트 복사
                </button>
              )}
            </div>

            {rightTab === 'oxe' ? (
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
                <div style={{ fontSize: 11.5, color: 'var(--muted)', marginBottom: 6 }}>
                  {oxeModeLabel || '좌측 PBX 버튼으로 생성/삭제 스크립트를 만들면 여기에 표시됩니다.'}
                </div>
                <textarea
                  className="console-box"
                  style={{ flex: 1, width: '100%', resize: 'none' }}
                  readOnly
                  value={oxeScript}
                  placeholder="# mgr -nodico -X / -x 스크립트가 이곳에 생성됩니다..."
                />
              </div>
            ) : actionResults.length > 0 ? (
              <div className="table-wrap" style={{ flex: 1 }}>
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
                    {actionResults.map((r, i) => (
                      <tr key={i}>
                        <td>{r.category}</td>
                        <td className="mono" style={{ fontWeight: 700 }}>{r.name}</td>
                        <td>
                          <span
                            className={`pill ${
                              r.status === 'CREATED' || r.status === 'DELETED'
                                ? 'ok'
                                : r.status === 'FAILED'
                                ? 'err'
                                : 'warn'
                            }`}
                          >
                            {r.status}
                          </span>
                        </td>
                        <td className="mono">{r.dbid || '-'}</td>
                        <td className="mono" style={{ fontSize: 11 }}>{r.path}</td>
                        <td style={{ fontSize: 11.5 }}>{r.detail}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="table-wrap" style={{ flex: 1 }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>구분</th>
                      <th>번호</th>
                      <th>건수</th>
                      <th>기존 위치 / 경로</th>
                    </tr>
                  </thead>
                  <tbody>
                    {findResults.length === 0 ? (
                      <tr>
                        <td colSpan={4} style={{ textAlign: 'center', color: 'var(--muted)', padding: 28 }}>
                          [Config 사전 검색] 또는 [Config 생성 / 삭제] 실행 결과가 여기에 표시됩니다.
                        </td>
                      </tr>
                    ) : (
                      findResults.map((r, i) => (
                        <tr key={i}>
                          <td>{r.category}</td>
                          <td className="mono" style={{ fontWeight: 700 }}>{r.name}</td>
                          <td>
                            <span className={`pill ${r.count > 0 ? 'warn' : 'ok'}`}>
                              {r.count > 0 ? `존재 (${r.count})` : '신규 가능 (0)'}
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
              </div>
            )}
          </div>

          <div className="card" style={{ height: 210, display: 'flex', flexDirection: 'column' }}>
            <div className="block-header" style={{ marginBottom: 6 }}>
              <div className="block-title-group">
                <span className="block-accent" />
                <span className="block-title">작업 로그</span>
              </div>
              <div style={{ display: 'flex', gap: 5 }}>
                <button className="btn xs" onClick={() => copyText(logs.join('\n'), '작업 로그')}>
                  복사
                </button>
                <button className="btn xs" onClick={() => setLogs([])}>
                  지우기
                </button>
              </div>
            </div>
            <div className="console-box" style={{ flex: 1 }}>
              {logs.join('\n')}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
