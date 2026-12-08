import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw, Trash2, X } from 'lucide-react';
import { api } from '../api/client';
import { useToast } from './Toast';
import {
  UnifiedDeleteExecuteResponse,
  UnifiedDeleteScanResponse,
  UnusedResourceItemDto,
} from '../types/portal';

interface Props {
  open: boolean;
  items: UnusedResourceItemDto[];
  canProvisionWrite: boolean;
  canPersonManage: boolean;
  canApRead: boolean;
  canMediaWrite: boolean;
  onClose: () => void;
  onDeleted: () => void;
}

export const UnusedUnifiedDeleteModal: React.FC<Props> = ({
  open,
  items,
  canProvisionWrite,
  canPersonManage,
  canApRead,
  canMediaWrite,
  onClose,
  onDeleted,
}) => {
  const { notify } = useToast();
  const [scanning, setScanning] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [includeLinkedDnForAgents, setIncludeLinkedDnForAgents] = useState(false);
  const [scanResp, setScanResp] = useState<UnifiedDeleteScanResponse | null>(null);
  const [execResp, setExecResp] = useState<UnifiedDeleteExecuteResponse | null>(null);

  // Layer toggles
  const [doRecsee, setDoRecsee] = useState(true);
  const [doSttChannel, setDoSttChannel] = useState(true);
  const [doSttAccount, setDoSttAccount] = useState(true);
  const [doApAgents, setDoApAgents] = useState(true);
  const [doPerson, setDoPerson] = useState(true);
  const [doApCtis, setDoApCtis] = useState(true);
  const [doGenesysConfig, setDoGenesysConfig] = useState(true);
  const [doOxe, setDoOxe] = useState(true);
  const [continueOnErr, setContinueOnErr] = useState(false);

  const customerName = useMemo(() => {
    const first = items.find((i) => i.customerName && i.customerName.trim());
    return first ? first.customerName.trim() : '';
  }, [items]);

  const buildScanPayload = (withLinkedDn: boolean) => {
    const dns = new Set<string>();
    const ctis = new Set<string>();
    const emps = new Set<string>();
    const unames = new Set<string>();

    items.forEach((it) => {
      if (it.resourceType === 'EXT') {
        if (it.extNum) dns.add(it.extNum);
        else if (it.resourceKey) dns.add(it.resourceKey);
        if (it.ctiLoginId) ctis.add(it.ctiLoginId);
        if (it.apAgentId) emps.add(it.apAgentId);
        if (it.personEmpId) emps.add(it.personEmpId);
        if (it.personUsername) unames.add(it.personUsername);
      } else {
        if (it.ctiLoginId) ctis.add(it.ctiLoginId);
        if (it.apAgentId) emps.add(it.apAgentId);
        if (it.personEmpId) emps.add(it.personEmpId);
        if (it.personUsername) unames.add(it.personUsername);
        if (!it.apAgentId && !it.personEmpId && it.resourceKey) emps.add(it.resourceKey);
        if (withLinkedDn && it.extNum) dns.add(it.extNum);
      }
    });

    return {
      customerName,
      dnSpec: Array.from(dns).join(' '),
      ctiSpec: Array.from(ctis).join(' '),
      employeeIdsRaw: Array.from(emps).join('\n'),
      userNamesRaw: Array.from(unames).join('\n'),
      includeOxeCheck: true,
    };
  };

  const runScan = async (withLinkedDn: boolean) => {
    setScanning(true);
    setScanResp(null);
    setExecResp(null);
    try {
      const res = await api.scanUnifiedDelete(buildScanPayload(withLinkedDn));
      setScanResp(res);
      setDoRecsee(canMediaWrite && (res.recseeChannels?.length || 0) > 0);
      setDoSttChannel(canMediaWrite && (res.sttChannels?.length || 0) > 0);
      setDoSttAccount(canMediaWrite && (res.sttAccounts?.length || 0) > 0);
      setDoApAgents(canPersonManage && canApRead && (res.apAgents?.length || 0) > 0);
      setDoPerson(canPersonManage && (res.persons?.length || 0) > 0);
      setDoApCtis(canPersonManage && canApRead && (res.apCtis?.length || 0) > 0);
      const hasCfg =
        (res.genesysConfig?.agentDnCount || 0) > 0 ||
        (res.genesysConfig?.placeCount || 0) > 0 ||
        (res.genesysConfig?.agentLoginCount || 0) > 0 ||
        (res.genesysConfig?.acdPositionCount || 0) > 0;
      setDoGenesysConfig(canProvisionWrite && hasCfg);
      const hasOxe = (res.oxeItems || []).some((x) => x.exists);
      setDoOxe(canProvisionWrite && Boolean(res.oxeSshEnabled) && hasOxe);
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setScanning(false);
    }
  };

  useEffect(() => {
    if (!open || items.length === 0) return;
    const hasOnlyAgents = items.every((i) => i.resourceType === 'AGENT');
    setIncludeLinkedDnForAgents(!hasOnlyAgents);
    void runScan(!hasOnlyAgents);
  }, [open, items]);

  if (!open) return null;

  const hasAgentWithExt = items.some((i) => i.resourceType === 'AGENT' && Boolean(i.extNum));

  const anySelectedToDelete = Boolean(
    scanResp &&
      ((doRecsee && scanResp.recseeChannels.length > 0) ||
        (doSttChannel && scanResp.sttChannels.length > 0) ||
        (doSttAccount && scanResp.sttAccounts.length > 0) ||
        (doApAgents && scanResp.apAgents.length > 0) ||
        (doPerson && scanResp.persons.length > 0) ||
        (doApCtis && scanResp.apCtis.length > 0) ||
        (doGenesysConfig &&
          ((scanResp.genesysConfig?.matchedDns?.length || 0) > 0 ||
            (scanResp.genesysConfig?.matchedCtis?.length || 0) > 0)) ||
        (doOxe && (scanResp.oxeItems || []).some((x) => x.exists)))
  );

  const handleExecute = async () => {
    if (!scanResp || !anySelectedToDelete) return;
    setExecuting(true);
    try {
      const matchedDns = scanResp.genesysConfig?.matchedDns || scanResp.dnList || [];
      const matchedCtis = scanResp.genesysConfig?.matchedCtis || scanResp.ctiList || [];
      const res = await api.executeUnifiedDelete({
        customerName: scanResp.customer || customerName,
        continueOnLayerError: continueOnErr,
        doRecsee,
        recseeItems: (scanResp.recseeChannels || []).map((c) => ({
          sysCode: c.sysCode,
          sysName: c.sysName,
          chNum: c.chNum,
          extNum: c.extNum,
          includeDual: false,
        })),
        doSttChannel,
        sttChannelExts: (scanResp.sttChannels || []).map((c) => c.ext),
        doSttAccount,
        sttAccountUserNums: (scanResp.sttAccounts || []).map((a) => a.userNum),
        doPerson,
        personTargets: (scanResp.persons || []).map((p) => ({
          originalUserName: p.userName,
          originalEmployeeId: p.employeeId,
          userName: p.userName,
          employeeId: p.employeeId,
        })),
        doApAgents,
        apAgentIds: (scanResp.apAgents || []).map((a) => a.agentId),
        doApCtis,
        apCtiTargets: scanResp.apCtis || [],
        doGenesysConfig,
        dnSpec: matchedDns.join(' '),
        ctiSpec: matchedCtis.join(' '),
        doAgentDn: matchedDns.length > 0,
        doPlace: matchedDns.length > 0,
        doAgentLogin: matchedCtis.length > 0,
        doAcdPosition: matchedCtis.length > 0,
        doOxe,
      });
      setExecResp(res);

      // Purge deleted entries from portal activity cache when execution succeeded
      if (res.ok) {
        await api
          .purgeUnusedDeleted({
            customerName: scanResp.customer || customerName,
            summaryIds: items.map((i) => i.id).filter((id) => id > 0),
            extNums: doRecsee || doGenesysConfig || doOxe ? matchedDns : [],
            apAgentIds: doApAgents ? (scanResp.apAgents || []).map((a) => a.agentId) : [],
            personEmpIds: doPerson ? (scanResp.persons || []).map((p) => p.employeeId) : [],
            ctiLoginIds: doGenesysConfig ? matchedCtis : [],
          })
          .catch(() => {});
      }

      notify(
        res.ok
          ? `통합 역순 삭제가 완료되었습니다 (${res.elapsedSeconds}s).`
          : '일부 단계에서 오류가 발생했습니다. 로그를 확인하세요.',
        res.ok ? 'ok' : 'warn'
      );
      onDeleted();
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setExecuting(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={() => !executing && onClose()}>
      <div
        className="modal-card"
        style={{ width: 760, maxWidth: 'calc(100vw - 28px)', maxHeight: '88vh' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Trash2 size={15} style={{ color: 'var(--err-fg, #ef4444)' }} />
            <span style={{ fontWeight: 700 }}>
              미사용 자원 통합 삭제 ({items.length}건{customerName ? ` · ${customerName}` : ''})
            </span>
          </div>
          <button type="button" className="btn xs" disabled={executing} onClick={onClose}>
            <X size={12} /> 닫기
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12, overflow: 'auto' }}>
          {/* Selected summary */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, padding: '8px 10px', borderRadius: 8, background: 'var(--surface-alt)', border: '1px solid var(--border)', fontSize: 12 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, alignItems: 'center' }}>
              <span style={{ fontWeight: 700 }}>선택 대상:</span>
              {items.slice(0, 8).map((i) => (
                <span key={i.id} className="chip">
                  {i.resourceType === 'EXT' ? '내선' : '상담사'} {i.resourceKey}
                  {i.displayName && i.displayName !== i.resourceKey ? `(${i.displayName})` : ''}
                </span>
              ))}
              {items.length > 8 && <span className="chip">외 {items.length - 8}건</span>}
            </div>
            {hasAgentWithExt && !execResp && (
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer', fontSize: 11.5 }}>
                <input
                  type="checkbox"
                  checked={includeLinkedDnForAgents}
                  disabled={scanning || executing}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setIncludeLinkedDnForAgents(next);
                    void runScan(next);
                  }}
                />
                연결된 내선(DN/녹취)도 함께 조회
              </label>
            )}
          </div>

          {scanning ? (
            <div style={{ padding: 36, textAlign: 'center', color: 'var(--muted)', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
              <Loader2 size={22} className="spin" />
              <div style={{ fontSize: 12.5 }}>
                3단계(녹취·STT) → 2단계(AP·Person) → 1단계(Config·OXE) 실존 대상 스캔 중...
              </div>
            </div>
          ) : execResp ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 12px', borderRadius: 8, background: execResp.ok ? 'var(--ok-bg, rgba(16,185,129,0.1))' : 'var(--warn-bg, rgba(245,158,11,0.12))', border: `1px solid ${execResp.ok ? 'var(--ok-bd, #10b981)' : 'var(--warn-bd, #f59e0b)'}` }}>
                {execResp.ok ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
                <strong style={{ fontSize: 12.5 }}>
                  {execResp.ok ? '통합 삭제 완료' : '일부 단계 오류 / 중단'} ({execResp.elapsedSeconds}s)
                </strong>
              </div>
              {execResp.layers.map((ly) => (
                <div key={ly.layer} className="card" style={{ padding: '8px 12px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12.5, fontWeight: 700 }}>
                    <span>{ly.stepName}</span>
                    <span className={`pill ${ly.status === 'SUCCESS' ? 'ok' : ly.status === 'SKIPPED' ? 'neutral' : 'err'}`}>
                      {ly.status} (삭제 {ly.deletedCount} / 스킵 {ly.skippedCount} / 실패 {ly.failedCount})
                    </span>
                  </div>
                  {ly.error && <div style={{ color: 'var(--err-fg, #ef4444)', fontSize: 11.5, marginTop: 4 }}>{ly.error}</div>}
                </div>
              ))}
              {execResp.logs.length > 0 && (
                <pre style={{ maxHeight: 180, overflow: 'auto', fontSize: 11, padding: 10, borderRadius: 8, background: 'var(--surface-alt)', border: '1px solid var(--border)', margin: 0 }}>
                  {execResp.logs.join('\n')}
                </pre>
              )}
            </div>
          ) : scanResp ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {scanResp.warnings.length > 0 && (
                <div style={{ padding: '8px 10px', borderRadius: 8, background: 'var(--warn-bg, rgba(245,158,11,0.12))', border: '1px solid var(--warn-bd, #f59e0b)', fontSize: 11.5 }}>
                  {scanResp.warnings.map((w, i) => (
                    <div key={i}>• {w}</div>
                  ))}
                </div>
              )}

              {/* Layer 3 */}
              <div className="card" style={{ padding: '10px 12px' }}>
                <div style={{ fontWeight: 700, fontSize: 12.5, marginBottom: 6 }}>
                  3단계 · 녹취(Recsee) 및 STT {!canMediaWrite && <span className="chip">권한 없음(media.write)</span>}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, opacity: canMediaWrite && scanResp.recseeChannels.length > 0 ? 1 : 0.55 }}>
                    <input
                      type="checkbox"
                      checked={doRecsee}
                      disabled={!canMediaWrite || scanResp.recseeChannels.length === 0}
                      onChange={(e) => setDoRecsee(e.target.checked)}
                    />
                    Recsee 녹취 채널: <strong>{scanResp.recseeChannels.length}건</strong>
                    {scanResp.recseeChannels.length > 0 && (
                      <span className="mono" style={{ color: 'var(--muted)', fontSize: 11 }}>
                        ({scanResp.recseeChannels.slice(0, 6).map((c) => `${c.extNum}/${c.sysCode}`).join(', ')}{scanResp.recseeChannels.length > 6 ? ' ...' : ''})
                      </span>
                    )}
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, opacity: canMediaWrite && scanResp.sttChannels.length > 0 ? 1 : 0.55 }}>
                    <input
                      type="checkbox"
                      checked={doSttChannel}
                      disabled={!canMediaWrite || scanResp.sttChannels.length === 0}
                      onChange={(e) => setDoSttChannel(e.target.checked)}
                    />
                    Voistore STT 채널: <strong>{scanResp.sttChannels.length}건</strong>
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, opacity: canMediaWrite && scanResp.sttAccounts.length > 0 ? 1 : 0.55 }}>
                    <input
                      type="checkbox"
                      checked={doSttAccount}
                      disabled={!canMediaWrite || scanResp.sttAccounts.length === 0}
                      onChange={(e) => setDoSttAccount(e.target.checked)}
                    />
                    Voistore STT 계정: <strong>{scanResp.sttAccounts.length}건</strong>
                  </label>
                </div>
              </div>

              {/* Layer 2 */}
              <div className="card" style={{ padding: '10px 12px' }}>
                <div style={{ fontWeight: 700, fontSize: 12.5, marginBottom: 6 }}>
                  2단계 · AP 계정 · Genesys Person · AP CTI {!canPersonManage && <span className="chip">권한 없음(person.manage)</span>}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, opacity: canPersonManage && canApRead && scanResp.apAgents.length > 0 ? 1 : 0.55 }}>
                    <input
                      type="checkbox"
                      checked={doApAgents}
                      disabled={!canPersonManage || !canApRead || scanResp.apAgents.length === 0}
                      onChange={(e) => setDoApAgents(e.target.checked)}
                    />
                    AP 상담사 계정: <strong>{scanResp.apAgents.length}건</strong>
                    {scanResp.apAgents.length > 0 && (
                      <span className="mono" style={{ color: 'var(--muted)', fontSize: 11 }}>
                        ({scanResp.apAgents.slice(0, 6).map((a) => a.agentId).join(', ')}{scanResp.apAgents.length > 6 ? ' ...' : ''})
                      </span>
                    )}
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, opacity: canPersonManage && scanResp.persons.length > 0 ? 1 : 0.55 }}>
                    <input
                      type="checkbox"
                      checked={doPerson}
                      disabled={!canPersonManage || scanResp.persons.length === 0}
                      onChange={(e) => setDoPerson(e.target.checked)}
                    />
                    Genesys Person: <strong>{scanResp.persons.length}건</strong>
                    {scanResp.persons.length > 0 && (
                      <span className="mono" style={{ color: 'var(--muted)', fontSize: 11 }}>
                        ({scanResp.persons.slice(0, 6).map((p) => p.employeeId || p.userName).join(', ')}{scanResp.persons.length > 6 ? ' ...' : ''})
                      </span>
                    )}
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, opacity: canPersonManage && canApRead && scanResp.apCtis.length > 0 ? 1 : 0.55 }}>
                    <input
                      type="checkbox"
                      checked={doApCtis}
                      disabled={!canPersonManage || !canApRead || scanResp.apCtis.length === 0}
                      onChange={(e) => setDoApCtis(e.target.checked)}
                    />
                    AP CTI 매핑: <strong>{scanResp.apCtis.length}건</strong>
                  </label>
                </div>
              </div>

              {/* Layer 1 */}
              <div className="card" style={{ padding: '10px 12px' }}>
                <div style={{ fontWeight: 700, fontSize: 12.5, marginBottom: 6 }}>
                  1단계 · Genesys Config 및 OXE 교환기 {!canProvisionWrite && <span className="chip">권한 없음(provision.write)</span>}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, opacity: canProvisionWrite && ((scanResp.genesysConfig?.agentDnCount || 0) + (scanResp.genesysConfig?.placeCount || 0) + (scanResp.genesysConfig?.agentLoginCount || 0) + (scanResp.genesysConfig?.acdPositionCount || 0)) > 0 ? 1 : 0.55 }}>
                    <input
                      type="checkbox"
                      checked={doGenesysConfig}
                      disabled={!canProvisionWrite || ((scanResp.genesysConfig?.agentDnCount || 0) + (scanResp.genesysConfig?.placeCount || 0) + (scanResp.genesysConfig?.agentLoginCount || 0) + (scanResp.genesysConfig?.acdPositionCount || 0)) === 0}
                      onChange={(e) => setDoGenesysConfig(e.target.checked)}
                    />
                    Genesys Config: Agent DN <strong>{scanResp.genesysConfig?.agentDnCount || 0}</strong> · Place <strong>{scanResp.genesysConfig?.placeCount || 0}</strong> · Login <strong>{scanResp.genesysConfig?.agentLoginCount || 0}</strong> · ACD <strong>{scanResp.genesysConfig?.acdPositionCount || 0}</strong>
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, opacity: canProvisionWrite && scanResp.oxeSshEnabled && (scanResp.oxeItems || []).some((x) => x.exists) ? 1 : 0.55 }}>
                    <input
                      type="checkbox"
                      checked={doOxe}
                      disabled={!canProvisionWrite || !scanResp.oxeSshEnabled || !(scanResp.oxeItems || []).some((x) => x.exists)}
                      onChange={(e) => setDoOxe(e.target.checked)}
                    />
                    OXE 교환기 실존 객체: <strong>{(scanResp.oxeItems || []).filter((x) => x.exists).length}건</strong>
                    {!scanResp.oxeSshEnabled && <span style={{ color: 'var(--muted)', fontSize: 11 }}>(OXE SSH 미활성)</span>}
                  </label>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11.5, color: 'var(--muted)' }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                  <input type="checkbox" checked={continueOnErr} onChange={(e) => setContinueOnErr(e.target.checked)} />
                  상위 단계 오류 시에도 하위 단계 계속 진행
                </label>
                <span>실행 전 자동 스냅샷 체크포인트가 생성됩니다.</span>
              </div>
            </div>
          ) : null}
        </div>

        <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
          <button
            type="button"
            className="btn sm"
            disabled={scanning || executing}
            onClick={() => void runScan(includeLinkedDnForAgents)}
          >
            <RefreshCw size={12} className={scanning ? 'spin' : undefined} /> 다시 스캔
          </button>
          <div style={{ display: 'flex', gap: 6 }}>
            <button type="button" className="btn sm" disabled={executing} onClick={onClose}>
              {execResp ? '닫기' : '취소'}
            </button>
            {!execResp && (
              <button
                type="button"
                className="btn sm danger"
                disabled={scanning || executing || !anySelectedToDelete}
                onClick={handleExecute}
              >
                {executing ? <Loader2 size={12} className="spin" /> : <Trash2 size={12} />}
                선택 단계 통합 삭제 실행
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
