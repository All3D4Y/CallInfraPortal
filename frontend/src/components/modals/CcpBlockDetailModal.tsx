import React, { useEffect, useState } from 'react';
import { Minus, Plus, Trash2, X } from 'lucide-react';
import {
  CcpBlockConfig,
  CcpBlockId,
  CcpCenterDetailDto,
  CcpSummaryResponse,
} from '../../types/portal';
import { CCP_BLOCK_META, clampNum, removeBlockFromWorkspace } from '../../utils/ccpGridLayout';
import { UserPreferences } from '../../utils/userPrefs';

interface Props {
  open: boolean;
  blockId: CcpBlockId | null;
  prefs: UserPreferences;
  summary: CcpSummaryResponse | null;
  centerDetail: CcpCenterDetailDto | null;
  onSavePrefs: (next: UserPreferences) => void;
  onClose: () => void;
}

export const CcpBlockDetailModal: React.FC<Props> = ({
  open,
  blockId,
  prefs,
  summary,
  centerDetail,
  onSavePrefs,
  onClose,
}) => {
  const [draft, setDraft] = useState<CcpBlockConfig | null>(null);
  const [warnWaiting, setWarnWaiting] = useState('3');
  const [warnWaitSec, setWarnWaitSec] = useState('30');
  const [warnSla, setWarnSla] = useState('85');

  useEffect(() => {
    if (!open || !blockId) return;
    const src = prefs.ccpWorkspace.blocks[blockId];
    setDraft({
      ...src,
      columns: { ...src.columns },
    });
    setWarnWaiting(String(prefs.ccpWarnWaiting ?? 3));
    setWarnWaitSec(String(prefs.ccpWarnWaitSec ?? 30));
    setWarnSla(String(prefs.ccpWarnSla ?? 85));
  }, [open, blockId, prefs]);

  if (!open || !blockId || !draft) return null;

  const meta = CCP_BLOCK_META[blockId];
  const globalFont = prefs.ccpWorkspace.fontSizePx || 12;
  const effectiveFont = draft.fontSizePx ?? globalFont;

  const isColOn = (key: string, def = true) =>
    draft.columns[key] !== undefined ? Boolean(draft.columns[key]) : def;

  const toggleCol = (key: string) => {
    setDraft((cur) => {
      if (!cur) return cur;
      const defMeta = meta.columns.find((c) => c.key === key);
      const now = cur.columns[key] !== undefined ? Boolean(cur.columns[key]) : defMeta?.defaultVisible !== false;
      return {
        ...cur,
        columns: { ...cur.columns, [key]: !now },
      };
    });
  };

  const handleSave = () => {
    const nextWs = {
      ...prefs.ccpWorkspace,
      blocks: {
        ...prefs.ccpWorkspace.blocks,
        [blockId]: draft,
      },
    };
    onSavePrefs({
      ...prefs,
      ccpWarnWaiting: clampNum(parseInt(warnWaiting, 10) || 3, 1, 999),
      ccpWarnWaitSec: clampNum(parseInt(warnWaitSec, 10) || 30, 1, 3600),
      ccpWarnSla: Math.max(1, Math.min(100, parseFloat(warnSla) || 85)),
      ccpWorkspace: nextWs,
    });
    onClose();
  };

  const handleRemoveBlock = () => {
    const nextBlocks = removeBlockFromWorkspace(prefs.ccpWorkspace.blocks, blockId);
    onSavePrefs({
      ...prefs,
      ccpWorkspace: { ...prefs.ccpWorkspace, blocks: nextBlocks },
    });
    onClose();
  };

  const renderHeaderCheck = (colKey: string, label: string, def = true) => {
    const on = isColOn(colKey, def);
    return (
      <th key={colKey} className={on ? '' : 'ccp-preview-col-off'}>
        <label
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            cursor: 'pointer',
            userSelect: 'none',
          }}
        >
          <input type="checkbox" checked={on} onChange={() => toggleCol(colKey)} />
          <span>{label}</span>
        </label>
      </th>
    );
  };

  const renderPreviewBody = () => {
    if (blockId === 'agents') {
      const sampleRows =
        centerDetail?.agents && centerDetail.agents.length > 0
          ? centerDetail.agents.slice(0, 5).map((a) => ({
              employeeId: a.employeeId,
              name: a.name,
              loginId: a.loginId || '-',
              placeDn: a.placeId || a.dnId || '-',
              groups: (a.agentGroups || []).join(', ') || '-',
              status: `${a.statusLabelKo}${a.reasonLabelKo ? ` (${a.reasonLabelKo})` : ''}`,
              duration: '01:24',
            }))
          : [
              { employeeId: '75505', name: '홍길동', loginId: '75505', placeDn: '63101', groups: '인바운드', status: '대기', duration: '02:15' },
              { employeeId: '75512', name: '김영희', loginId: '75512', placeDn: '63102', groups: '인바운드', status: '통화 중', duration: '04:08' },
              { employeeId: '75518', name: '이철수', loginId: '75518', placeDn: '63103', groups: '아웃바운드', status: '이석 (휴식)', duration: '00:52' },
            ];

      return (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                {renderHeaderCheck('employeeId', '사번', true)}
                {renderHeaderCheck('name', '이름', true)}
                {renderHeaderCheck('loginId', 'Login-ID', false)}
                {renderHeaderCheck('placeDn', 'Place/내선', false)}
                {renderHeaderCheck('groups', '소속그룹', false)}
                {renderHeaderCheck('status', '상태', true)}
                {renderHeaderCheck('duration', '지속시간', true)}
              </tr>
            </thead>
            <tbody>
              {sampleRows.map((r, i) => (
                <tr key={i}>
                  <td className={`mono ${isColOn('employeeId', true) ? '' : 'ccp-preview-col-off'}`}>{r.employeeId}</td>
                  <td className={isColOn('name', true) ? '' : 'ccp-preview-col-off'} style={{ fontWeight: 700 }}>{r.name}</td>
                  <td className={`mono ${isColOn('loginId', false) ? '' : 'ccp-preview-col-off'}`}>{r.loginId}</td>
                  <td className={`mono ${isColOn('placeDn', false) ? '' : 'ccp-preview-col-off'}`}>{r.placeDn}</td>
                  <td className={isColOn('groups', false) ? '' : 'ccp-preview-col-off'}>{r.groups}</td>
                  <td className={isColOn('status', true) ? '' : 'ccp-preview-col-off'}>{r.status}</td>
                  <td className={`mono ${isColOn('duration', true) ? '' : 'ccp-preview-col-off'}`}>{r.duration}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }

    if (blockId === 'queues') {
      const rows =
        centerDetail?.queues && centerDetail.queues.length > 0
          ? centerDetail.queues.slice(0, 5).map((q) => ({
              objectType: q.objectType,
              objectId: q.objectId,
              label: q.label || q.objectId,
              waitingCalls: q.waitingCalls,
              maxWait: '00:12',
              enteredCalls: q.enteredCalls,
              answeredCalls: q.answeredCalls,
              abandonedCalls: q.abandonedCalls,
              answerRate: `${q.answerRatePercent}%`,
              sla: `${q.serviceFactorPercent}%`,
            }))
          : [
              { objectType: 'RoutePoint', objectId: '63501', label: '대표 인입 큐', waitingCalls: 2, maxWait: '00:18', enteredCalls: 48, answeredCalls: 45, abandonedCalls: 1, answerRate: '93.8%', sla: '91.2%' },
              { objectType: 'VirtQueue', objectId: 'VQ_01', label: '상담연결 VQ', waitingCalls: 0, maxWait: '00:00', enteredCalls: 32, answeredCalls: 30, abandonedCalls: 2, answerRate: '93.8%', sla: '95.0%' },
            ];

      return (
        <div className="table-wrap">
          <table className="data-table centered">
            <thead>
              <tr>
                {renderHeaderCheck('objectType', '구분', true)}
                {renderHeaderCheck('objectId', 'ID', false)}
                {renderHeaderCheck('label', '오브젝트명', true)}
                {renderHeaderCheck('waitingCalls', '대기호', true)}
                {renderHeaderCheck('maxWait', '최장대기', true)}
                {renderHeaderCheck('enteredCalls', '인입', true)}
                {renderHeaderCheck('answeredCalls', '응답', true)}
                {renderHeaderCheck('abandonedCalls', '포기', true)}
                {renderHeaderCheck('answerRate', '응답률', false)}
                {renderHeaderCheck('sla', 'SLA', true)}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  <td className={isColOn('objectType', true) ? '' : 'ccp-preview-col-off'}>{r.objectType}</td>
                  <td className={`mono ${isColOn('objectId', false) ? '' : 'ccp-preview-col-off'}`}>{r.objectId}</td>
                  <td className={isColOn('label', true) ? '' : 'ccp-preview-col-off'} style={{ textAlign: 'left' }}>{r.label}</td>
                  <td className={`mono ${isColOn('waitingCalls', true) ? '' : 'ccp-preview-col-off'}`}>{r.waitingCalls}</td>
                  <td className={`mono ${isColOn('maxWait', true) ? '' : 'ccp-preview-col-off'}`}>{r.maxWait}</td>
                  <td className={`mono ${isColOn('enteredCalls', true) ? '' : 'ccp-preview-col-off'}`}>{r.enteredCalls}</td>
                  <td className={`mono ${isColOn('answeredCalls', true) ? '' : 'ccp-preview-col-off'}`}>{r.answeredCalls}</td>
                  <td className={`mono ${isColOn('abandonedCalls', true) ? '' : 'ccp-preview-col-off'}`}>{r.abandonedCalls}</td>
                  <td className={`mono ${isColOn('answerRate', false) ? '' : 'ccp-preview-col-off'}`}>{r.answerRate}</td>
                  <td className={`mono ${isColOn('sla', true) ? '' : 'ccp-preview-col-off'}`}>{r.sla}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }

    if (blockId === 'centers') {
      const rows =
        summary?.centers && summary.centers.length > 0
          ? summary.centers.slice(0, 4).map((c) => ({
              customerName: c.customerName,
              primaryAgentGroup: c.primaryAgentGroup || '-',
              loggedInAgents: c.loggedInAgents,
              waitAgents: c.waitAgents,
              onCallAgents: c.onCallAgents,
              acwAgents: c.acwAgents,
              notReadyAgents: c.notReadyAgents,
              reasonDetail: '0/0/0/0/0',
              waitingCalls: c.waitingCalls,
              maxWait: '00:05',
              enteredCalls: c.enteredCalls,
              answeredCalls: c.answeredCalls,
              abandonedCalls: c.abandonedCalls,
              answerRate: `${c.answerRatePercent}%`,
              sla: `${c.slaPercent}%`,
            }))
          : [
              { customerName: '코카콜라', primaryAgentGroup: '코카콜라-IB', loggedInAgents: 14, waitAgents: 9, onCallAgents: 2, acwAgents: 1, notReadyAgents: 2, reasonDetail: '1/1/0/0/0', waitingCalls: 1, maxWait: '00:10', enteredCalls: 25, answeredCalls: 24, abandonedCalls: 0, answerRate: '96%', sla: '95%' },
            ];

      return (
        <div className="table-wrap">
          <table className="data-table centered">
            <thead>
              <tr>
                {renderHeaderCheck('customerName', '센터명', true)}
                {renderHeaderCheck('primaryAgentGroup', '대표그룹', true)}
                {renderHeaderCheck('loggedInAgents', '로그인', true)}
                {renderHeaderCheck('waitAgents', '대기', true)}
                {renderHeaderCheck('onCallAgents', '통화', true)}
                {renderHeaderCheck('acwAgents', '후처리', true)}
                {renderHeaderCheck('notReadyAgents', '총이석', true)}
                {renderHeaderCheck('reasonDetail', '사유', true)}
                {renderHeaderCheck('waitingCalls', '대기호', true)}
                {renderHeaderCheck('maxWait', '최장대기', true)}
                {renderHeaderCheck('enteredCalls', '인입', true)}
                {renderHeaderCheck('answeredCalls', '응답', true)}
                {renderHeaderCheck('abandonedCalls', '포기', true)}
                {renderHeaderCheck('answerRate', '응답률', true)}
                {renderHeaderCheck('sla', 'SLA', true)}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  <td className={isColOn('customerName', true) ? '' : 'ccp-preview-col-off'} style={{ textAlign: 'left', fontWeight: 700 }}>{r.customerName}</td>
                  <td className={`mono ${isColOn('primaryAgentGroup', true) ? '' : 'ccp-preview-col-off'}`}>{r.primaryAgentGroup}</td>
                  <td className={`mono ${isColOn('loggedInAgents', true) ? '' : 'ccp-preview-col-off'}`}>{r.loggedInAgents}</td>
                  <td className={`mono ${isColOn('waitAgents', true) ? '' : 'ccp-preview-col-off'}`}>{r.waitAgents}</td>
                  <td className={`mono ${isColOn('onCallAgents', true) ? '' : 'ccp-preview-col-off'}`}>{r.onCallAgents}</td>
                  <td className={`mono ${isColOn('acwAgents', true) ? '' : 'ccp-preview-col-off'}`}>{r.acwAgents}</td>
                  <td className={`mono ${isColOn('notReadyAgents', true) ? '' : 'ccp-preview-col-off'}`}>{r.notReadyAgents}</td>
                  <td className={`mono ${isColOn('reasonDetail', true) ? '' : 'ccp-preview-col-off'}`}>{r.reasonDetail}</td>
                  <td className={`mono ${isColOn('waitingCalls', true) ? '' : 'ccp-preview-col-off'}`}>{r.waitingCalls}</td>
                  <td className={`mono ${isColOn('maxWait', true) ? '' : 'ccp-preview-col-off'}`}>{r.maxWait}</td>
                  <td className={`mono ${isColOn('enteredCalls', true) ? '' : 'ccp-preview-col-off'}`}>{r.enteredCalls}</td>
                  <td className={`mono ${isColOn('answeredCalls', true) ? '' : 'ccp-preview-col-off'}`}>{r.answeredCalls}</td>
                  <td className={`mono ${isColOn('abandonedCalls', true) ? '' : 'ccp-preview-col-off'}`}>{r.abandonedCalls}</td>
                  <td className={`mono ${isColOn('answerRate', true) ? '' : 'ccp-preview-col-off'}`}>{r.answerRate}</td>
                  <td className={`mono ${isColOn('sla', true) ? '' : 'ccp-preview-col-off'}`}>{r.sla}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }

    // Card-based previews (kpi, calls, sla)
    const sampleValues: Record<string, string> = {
      waiting: '2',
      maxWait: '00:14',
      agentsOnline: '14 / 9',
      agentsBreakdown: '2 / 1 / 2',
      callsToday: '48 / 45 / 1',
      sla: '93.8%',
      entered: '48',
      answered: '45 (93.8%)',
      abandoned: '1 (2.1%)',
      aht: '03:12',
      detailFooter: 'IB 30 · OB 18 · 통화 01:24:10',
      slaGauge: '93.8%',
      alertWaiting: '정상 (0콜)',
      alertWaitTime: '정상 (0초)',
      alertSla: '정상 (93.8%)',
    };

    return (
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8 }}>
        {meta.columns.map((col) => {
          const on = isColOn(col.key, col.defaultVisible !== false);
          return (
            <label
              key={col.key}
              className={`kpi-card ${on ? '' : 'ccp-preview-col-off'}`}
              style={{ cursor: 'pointer', userSelect: 'none' }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <input type="checkbox" checked={on} onChange={() => toggleCol(col.key)} />
                <span className="kpi-label" style={{ margin: 0 }}>{col.label}</span>
              </div>
              <span className="kpi-value mono" style={{ fontSize: 16 }}>
                {sampleValues[col.key] || '-'}
              </span>
            </label>
          );
        })}
      </div>
    );
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        style={{ width: 'min(760px, 95vw)', maxHeight: '90vh' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <span style={{ fontWeight: 800, fontSize: 13.5 }}>{meta.title} · 세부 설정</span>
          <button type="button" className="btn xs" onClick={onClose}>
            <X size={14} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {/* Compact Top Controls: Individual Font + Hide Title Bar + Row Filter */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap',
              padding: '8px 10px',
              borderRadius: 7,
              background: 'var(--surface-alt)',
              border: '1px solid var(--border)',
              fontSize: 12,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <span style={{ fontWeight: 600 }}>폰트</span>
                <button
                  type="button"
                  className="btn xs"
                  onClick={() =>
                    setDraft((d) =>
                      d ? { ...d, fontSizePx: clampNum((d.fontSizePx ?? globalFont) - 1, 8, 24) } : d
                    )
                  }
                >
                  <Minus size={11} />
                </button>
                <span className="chip mono">
                  {draft.fontSizePx ? `${effectiveFont}px` : `${globalFont}px(전역)`}
                </span>
                <button
                  type="button"
                  className="btn xs"
                  onClick={() =>
                    setDraft((d) =>
                      d ? { ...d, fontSizePx: clampNum((d.fontSizePx ?? globalFont) + 1, 8, 24) } : d
                    )
                  }
                >
                  <Plus size={11} />
                </button>
                {draft.fontSizePx !== undefined && (
                  <button
                    type="button"
                    className="btn xs"
                    onClick={() => setDraft((d) => (d ? { ...d, fontSizePx: undefined } : d))}
                  >
                    전역
                  </button>
                )}
              </div>

              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer', fontWeight: 600 }}>
                <input
                  type="checkbox"
                  checked={Boolean(draft.hideTitleBar)}
                  onChange={(e) =>
                    setDraft((d) => (d ? { ...d, hideTitleBar: e.target.checked } : d))
                  }
                />
                타이틀 숨김
              </label>
            </div>

            {meta.rowFilters.length > 0 && (
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <span style={{ fontWeight: 600 }}>행 표시</span>
                <select
                  className="select sm"
                  style={{ width: 130 }}
                  value={draft.rowFilter}
                  onChange={(e) =>
                    setDraft((d) => (d ? { ...d, rowFilter: e.target.value } : d))
                  }
                >
                  {meta.rowFilters.map((rf) => (
                    <option key={rf.value} value={rf.value}>
                      {rf.label}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {blockId === 'sla' && (
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', fontSize: 12, alignItems: 'center' }}>
              <span style={{ fontWeight: 600 }}>경보 기준:</span>
              <label>대기&gt;=</label>
              <input className="input sm mono" style={{ width: 52 }} value={warnWaiting} onChange={(e) => setWarnWaiting(e.target.value)} />
              <label>최장(초)&gt;=</label>
              <input className="input sm mono" style={{ width: 56 }} value={warnWaitSec} onChange={(e) => setWarnWaitSec(e.target.value)} />
              <label>SLA(%)&lt;</label>
              <input className="input sm mono" style={{ width: 54 }} value={warnSla} onChange={(e) => setWarnSla(e.target.value)} />
            </div>
          )}

          {/* Table / Card Visual Preview with Inline Header Checkboxes */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
              열 이름 옆 체크를 해제하면 회색으로 비활성화되며 실제 위젯에서 제외됩니다.
            </div>
            {renderPreviewBody()}
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn xs danger" onClick={handleRemoveBlock}>
            <Trash2 size={11} /> 위젯에서 제거
          </button>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn primary" onClick={handleSave}>
              저장
            </button>
            <button type="button" className="btn" onClick={onClose}>
              취소
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
