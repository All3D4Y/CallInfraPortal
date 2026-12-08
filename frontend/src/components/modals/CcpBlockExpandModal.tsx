import React, { useEffect, useMemo, useState } from 'react';
import { Maximize2, Search, X } from 'lucide-react';
import {
  CcpBlockId,
  CcpCenterDetailDto,
  CcpCenterSummaryDto,
  CcpSummaryResponse,
} from '../../types/portal';
import { CCP_BLOCK_META } from '../../utils/ccpGridLayout';
import { formatCcpDuration, getLiveMaxWaitSec } from '../ccp/CcpWidgetCanvas';

const REASON_KEYS = ['휴식', '식사', '교육', '회의', '프리뷰'];

function agentStatusPriority(statusName: string): number {
  if (statusName === 'NotReadyForNextCall') return 1;
  if (statusName.startsWith('Call')) return 2;
  if (statusName.startsWith('AfterCallWork')) return 3;
  if (statusName === 'WaitForNextCall') return 4;
  if (statusName === 'LoggedOut') return 9;
  return 5;
}

export type ExpandableCcpBlockId = Extract<CcpBlockId, 'centers' | 'queues' | 'agents'>;

interface Props {
  open: boolean;
  blockId: ExpandableCcpBlockId | null;
  selectedCenter: string;
  summary: CcpSummaryResponse | null;
  centerDetail: CcpCenterDetailDto | null;
  nowSec: number;
  favoriteCustomers: string[];
  warnWaitCount: number;
  warnWaitSec: number;
  warnSla: number;
  onSelectCenter?: (customerName: string) => void;
  onClose: () => void;
}

export const CcpBlockExpandModal: React.FC<Props> = ({
  open,
  blockId,
  selectedCenter,
  summary,
  centerDetail,
  nowSec,
  favoriteCustomers,
  warnWaitCount,
  warnWaitSec,
  warnSla,
  onSelectCenter,
  onClose,
}) => {
  const [search, setSearch] = useState('');
  const [queueFilter, setQueueFilter] = useState<'ALL' | 'ACTIVE' | 'RSI' | 'VQ'>('ALL');
  const [agentFilter, setAgentFilter] = useState<'ACTIVE' | 'ALL' | 'WAIT' | 'CALL' | 'ACW' | 'NR'>('ACTIVE');
  const [centerFilter, setCenterFilter] = useState<'ALL' | 'LOGGED_IN' | 'TRAFFIC' | 'ALERT' | 'FAVORITES'>('ALL');

  useEffect(() => {
    if (!open) return;
    setSearch('');
    setQueueFilter('ALL');
    setAgentFilter('ACTIVE');
    setCenterFilter('ALL');
  }, [open, blockId, selectedCenter]);

  const qLower = search.trim().toLowerCase();

  const queuesList = useMemo(() => {
    const raw = [...(centerDetail?.queues || [])];
    return raw
      .filter((item) => {
        if (queueFilter === 'ACTIVE' && item.waitingCalls <= 0 && item.enteredCalls <= 0) return false;
        if (queueFilter === 'RSI' && !item.objectType.toLowerCase().includes('route')) return false;
        if (queueFilter === 'VQ' && !item.objectType.toLowerCase().includes('virt')) return false;
        if (qLower) {
          const hay = `${item.objectType} ${item.objectId} ${item.label || ''}`.toLowerCase();
          if (!hay.includes(qLower)) return false;
        }
        return true;
      })
      .sort((a, b) => b.waitingCalls - a.waitingCalls || b.enteredCalls - a.enteredCalls || (a.label || a.objectId).localeCompare(b.label || b.objectId, 'ko'));
  }, [centerDetail, queueFilter, qLower]);

  const queueTotals = useMemo(() => {
    let waiting = 0;
    let entered = 0;
    let answered = 0;
    let abandoned = 0;
    for (const q of queuesList) {
      waiting += q.waitingCalls;
      entered += q.enteredCalls;
      answered += q.answeredCalls;
      abandoned += q.abandonedCalls;
    }
    return { waiting, entered, answered, abandoned };
  }, [queuesList]);

  const agentsList = useMemo(() => {
    const raw = [...(centerDetail?.agents || [])];
    return raw
      .filter((a) => {
        if (agentFilter === 'ACTIVE' && a.statusName === 'LoggedOut') return false;
        if (agentFilter === 'WAIT' && a.statusName !== 'WaitForNextCall') return false;
        if (agentFilter === 'CALL' && !a.statusName.startsWith('Call')) return false;
        if (agentFilter === 'ACW' && !a.statusName.startsWith('AfterCallWork')) return false;
        if (agentFilter === 'NR' && a.statusName !== 'NotReadyForNextCall') return false;
        if (qLower) {
          const hay = `${a.employeeId} ${a.name} ${a.loginId || ''} ${a.placeId || ''} ${a.dnId || ''} ${(a.agentGroups || []).join(' ')} ${a.statusLabelKo} ${a.reasonLabelKo || ''}`.toLowerCase();
          if (!hay.includes(qLower)) return false;
        }
        return true;
      })
      .sort(
        (a, b) =>
          agentStatusPriority(a.statusName) - agentStatusPriority(b.statusName) ||
          (a.name || a.employeeId).localeCompare(b.name || b.employeeId, 'ko')
      );
  }, [centerDetail, agentFilter, qLower]);

  const agentCounts = useMemo(() => {
    const raw = centerDetail?.agents || [];
    let active = 0;
    let wait = 0;
    let call = 0;
    let acw = 0;
    let nr = 0;
    for (const a of raw) {
      if (a.statusName !== 'LoggedOut') active++;
      if (a.statusName === 'WaitForNextCall') wait++;
      if (a.statusName.startsWith('Call')) call++;
      if (a.statusName.startsWith('AfterCallWork')) acw++;
      if (a.statusName === 'NotReadyForNextCall') nr++;
    }
    return { total: raw.length, active, wait, call, acw, nr };
  }, [centerDetail]);

  const centersList = useMemo(() => {
    const raw = [...(summary?.centers || [])];
    const favSet = new Set(favoriteCustomers);
    return raw
      .filter((c) => {
        if (centerFilter === 'LOGGED_IN' && c.loggedInAgents <= 0) return false;
        if (centerFilter === 'TRAFFIC' && c.loggedInAgents <= 0 && c.waitingCalls <= 0 && c.enteredCalls <= 0) return false;
        if (centerFilter === 'ALERT') {
          const liveMax = getLiveMaxWaitSec(c, nowSec);
          const hasAlert =
            c.waitingCalls >= warnWaitCount ||
            (c.waitingCalls > 0 && liveMax >= warnWaitSec) ||
            (c.enteredCalls > 0 && c.slaPercent < warnSla);
          if (!hasAlert) return false;
        }
        if (centerFilter === 'FAVORITES' && !favSet.has(c.customerName)) return false;
        if (qLower) {
          const hay = `${c.customerName} ${c.primaryAgentGroup || ''}`.toLowerCase();
          if (!hay.includes(qLower)) return false;
        }
        return true;
      })
      .sort((a, b) => b.waitingCalls - a.waitingCalls || b.loggedInAgents - a.loggedInAgents || a.customerName.localeCompare(b.customerName, 'ko'));
  }, [summary, favoriteCustomers, centerFilter, qLower, nowSec, warnWaitCount, warnWaitSec, warnSla]);

  if (!open || !blockId) return null;

  const meta = CCP_BLOCK_META[blockId];
  const headerSubtitle =
    blockId === 'centers'
      ? `전체 ${summary?.centers?.length || 0}개 센터 · 실시간 스트림`
      : selectedCenter
        ? `${selectedCenter} · 실시간 스트림`
        : '실시간 스트림';

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        style={{
          width: blockId === 'centers' ? 'min(1340px, 95vw)' : 'min(1180px, 94vw)',
          height: '86vh',
          maxHeight: '92vh',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
            <Maximize2 size={15} style={{ color: 'var(--primary)', flexShrink: 0 }} />
            <span style={{ fontWeight: 800, fontSize: 14.5, whiteSpace: 'nowrap' }}>{meta.title}</span>
            <span className="pill ok" style={{ fontSize: 11 }}>
              <span className="dot" /> LIVE
            </span>
            <span style={{ fontSize: 12, color: 'var(--muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {headerSubtitle}
            </span>
          </div>
          <button type="button" className="btn xs" onClick={onClose}>
            <X size={13} /> 닫기
          </button>
        </div>

        {/* Filter Toolbar */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 8,
            padding: '10px 18px',
            borderBottom: '1px solid color-mix(in srgb, var(--border) 72%, transparent)',
            background: 'var(--surface-alt)',
            flexShrink: 0,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
            {blockId === 'queues' && (
              <>
                {(
                  [
                    ['ALL', `전체 (${centerDetail?.queues?.length || 0})`],
                    ['ACTIVE', '활성(대기·인입>0)'],
                    ['RSI', 'RoutePoint (RSI)'],
                    ['VQ', 'VirtQueue'],
                  ] as const
                ).map(([val, lbl]) => (
                  <button
                    key={val}
                    type="button"
                    className={`btn xs ${queueFilter === val ? 'primary' : ''}`}
                    onClick={() => setQueueFilter(val)}
                  >
                    {lbl}
                  </button>
                ))}
              </>
            )}

            {blockId === 'agents' && (
              <>
                {(
                  [
                    ['ACTIVE', `활동 전체 (${agentCounts.active})`],
                    ['WAIT', `대기 (${agentCounts.wait})`],
                    ['CALL', `통화 중 (${agentCounts.call})`],
                    ['ACW', `후처리 (${agentCounts.acw})`],
                    ['NR', `이석 (${agentCounts.nr})`],
                    ['ALL', `전체/로그아웃 포함 (${agentCounts.total})`],
                  ] as const
                ).map(([val, lbl]) => (
                  <button
                    key={val}
                    type="button"
                    className={`btn xs ${agentFilter === val ? 'primary' : ''}`}
                    onClick={() => setAgentFilter(val)}
                  >
                    {lbl}
                  </button>
                ))}
              </>
            )}

            {blockId === 'centers' && (
              <>
                {(
                  [
                    ['ALL', `전체 (${summary?.centers?.length || 0})`],
                    ['LOGGED_IN', '로그인 > 0'],
                    ['TRAFFIC', '트래픽 활성'],
                    ['ALERT', '경보 발생'],
                    ['FAVORITES', '즐겨찾기'],
                  ] as const
                ).map(([val, lbl]) => (
                  <button
                    key={val}
                    type="button"
                    className={`btn xs ${centerFilter === val ? 'primary' : ''}`}
                    onClick={() => setCenterFilter(val)}
                  >
                    {lbl}
                  </button>
                ))}
              </>
            )}
          </div>

          <div style={{ position: 'relative', width: 240, maxWidth: '100%' }}>
            <Search size={13} style={{ position: 'absolute', left: 9, top: '50%', transform: 'translateY(-50%)', color: 'var(--muted)' }} />
            <input
              className="input sm"
              style={{ width: '100%', paddingLeft: 28 }}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                blockId === 'queues'
                  ? 'RSI / VQ / 오브젝트명 검색...'
                  : blockId === 'agents'
                    ? '사번, 이름, 내선, 그룹 검색...'
                    : '센터명, 대표그룹 검색...'
              }
            />
          </div>
        </div>

        {/* Table Content */}
        <div className="modal-body" style={{ padding: 14, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' }}>
          <div className="table-wrap is-fit" style={{ flex: 1, minHeight: 0 }}>
            {blockId === 'queues' && (
              <table className="data-table centered">
                <thead>
                  <tr>
                    <th style={{ width: 100 }}>구분</th>
                    <th style={{ width: 140 }}>ID</th>
                    <th style={{ textAlign: 'left' }}>오브젝트명</th>
                    <th style={{ width: 76 }}>대기호</th>
                    <th style={{ width: 90 }}>최장대기</th>
                    <th style={{ width: 82 }}>인입</th>
                    <th style={{ width: 82 }}>응답</th>
                    <th style={{ width: 82 }}>포기</th>
                    <th style={{ width: 84 }}>응답률</th>
                    <th style={{ width: 84 }}>SLA</th>
                  </tr>
                </thead>
                <tbody>
                  {queuesList.length === 0 ? (
                    <tr>
                      <td colSpan={10} style={{ padding: 36, color: 'var(--muted)' }}>
                        조건에 일치하는 큐/RSI 데이터가 없습니다.
                      </td>
                    </tr>
                  ) : (
                    queuesList.map((q) => (
                      <tr key={`${q.objectType}:${q.objectId}`}>
                        <td>
                          <span className="chip">{q.objectType}</span>
                        </td>
                        <td className="mono" style={{ fontSize: 12, color: 'var(--muted)' }}>
                          {q.objectId}
                        </td>
                        <td className="mono" style={{ textAlign: 'left', fontWeight: 600 }}>
                          <span>{q.label || q.objectId}</span>
                          {q.primaryForCenter && (
                            <span className="pill ok" style={{ marginLeft: 6, fontSize: 10, padding: '1px 6px' }}>
                              대표
                            </span>
                          )}
                        </td>
                        <td
                          className="mono"
                          style={{ fontWeight: 800, color: q.waitingCalls >= warnWaitCount ? 'var(--err-fg)' : undefined }}
                        >
                          {q.waitingCalls}
                        </td>
                        <td className="mono">{formatCcpDuration(q.maxWaitTimeSec)}</td>
                        <td className="mono" style={{ fontWeight: 700 }}>{q.enteredCalls}</td>
                        <td className="mono">{q.answeredCalls}</td>
                        <td className="mono">{q.abandonedCalls}</td>
                        <td className="mono">{q.answerRatePercent}%</td>
                        <td className="mono">{q.serviceFactorPercent}%</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}

            {blockId === 'agents' && (
              <table className="data-table">
                <thead>
                  <tr>
                    <th style={{ width: 115 }}>사번</th>
                    <th style={{ width: 130 }}>이름</th>
                    <th style={{ width: 115 }}>Login-ID</th>
                    <th style={{ width: 120 }}>Place / 내선</th>
                    <th>소속 그룹</th>
                    <th style={{ width: 160 }}>상태</th>
                    <th style={{ width: 96 }}>지속시간</th>
                  </tr>
                </thead>
                <tbody>
                  {agentsList.length === 0 ? (
                    <tr>
                      <td colSpan={7} style={{ textAlign: 'center', padding: 36, color: 'var(--muted)' }}>
                        조건에 일치하는 상담원이 없습니다.
                      </td>
                    </tr>
                  ) : (
                    agentsList.map((a) => {
                      const dur = a.stateChangedAtEpoch > 0 ? Math.max(0, nowSec - a.stateChangedAtEpoch) : 0;
                      const pillCls =
                        a.statusName === 'WaitForNextCall'
                          ? 'ok'
                          : a.statusName.startsWith('Call')
                            ? 'warn'
                            : a.statusName === 'NotReadyForNextCall'
                              ? 'err'
                              : '';
                      return (
                        <tr key={a.employeeId}>
                          <td className="mono">{a.employeeId}</td>
                          <td style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{a.name}</td>
                          <td className="mono">{a.loginId || '-'}</td>
                          <td className="mono">{a.placeId || a.dnId || '-'}</td>
                          <td style={{ color: 'var(--muted)' }}>{(a.agentGroups || []).join(', ') || '-'}</td>
                          <td>
                            <span className={`pill ${pillCls}`}>
                              {a.statusLabelKo}
                              {a.reasonLabelKo ? ` (${a.reasonLabelKo})` : ''}
                            </span>
                          </td>
                          <td className="mono" style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>
                            {a.stateChangedAtEpoch > 0 ? formatCcpDuration(dur) : '-'}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            )}

            {blockId === 'centers' && (
              <table className="data-table centered">
                <thead>
                  <tr>
                    <th style={{ textAlign: 'left', minWidth: 135 }}>센터명</th>
                    <th style={{ minWidth: 120 }}>대표그룹</th>
                    <th>로그인</th>
                    <th>대기</th>
                    <th>통화</th>
                    <th>후처리</th>
                    <th>총이석</th>
                    <th>휴/식/교/회/프</th>
                    <th>대기호</th>
                    <th>최장대기</th>
                    <th>인입</th>
                    <th>응답</th>
                    <th>포기</th>
                    <th>응답률</th>
                    <th>SLA</th>
                  </tr>
                </thead>
                <tbody>
                  {centersList.length === 0 ? (
                    <tr>
                      <td colSpan={15} style={{ padding: 36, color: 'var(--muted)' }}>
                        조건에 일치하는 센터가 없습니다.
                      </td>
                    </tr>
                  ) : (
                    centersList.map((c: CcpCenterSummaryDto) => {
                      const liveMax = getLiveMaxWaitSec(c, nowSec);
                      const alertW = c.waitingCalls >= warnWaitCount;
                      const alertT = c.waitingCalls > 0 && liveMax >= warnWaitSec;
                      const alertS = c.enteredCalls > 0 && c.slaPercent < warnSla;
                      const reasonStr = REASON_KEYS.map((k) => c.reasonCounts?.[k] ?? 0).join('/');
                      return (
                        <tr
                          key={c.customerName}
                          style={{ cursor: onSelectCenter ? 'pointer' : undefined }}
                          title={onSelectCenter ? '클릭하여 해당 센터 상세보기로 이동' : undefined}
                          onClick={
                            onSelectCenter
                              ? () => {
                                  onSelectCenter(c.customerName);
                                  onClose();
                                }
                              : undefined
                          }
                        >
                          <td style={{ fontWeight: 700, textAlign: 'left', whiteSpace: 'nowrap' }}>{c.customerName}</td>
                          <td className="mono">{c.primaryAgentGroup || '-'}</td>
                          <td className="mono" style={{ fontWeight: 700 }}>{c.loggedInAgents}</td>
                          <td className="mono" style={{ color: 'var(--primary)', fontWeight: 700 }}>{c.waitAgents}</td>
                          <td className="mono">{c.onCallAgents}</td>
                          <td className="mono">{c.acwAgents}</td>
                          <td className="mono">{c.notReadyAgents}</td>
                          <td className="mono" style={{ color: 'var(--muted)' }}>{reasonStr}</td>
                          <td className="mono" style={{ fontWeight: 800, color: alertW ? 'var(--err-fg)' : undefined }}>
                            {c.waitingCalls}
                          </td>
                          <td className="mono" style={{ color: alertT ? 'var(--err-fg)' : undefined }}>
                            {formatCcpDuration(liveMax)}
                          </td>
                          <td className="mono">{c.enteredCalls}</td>
                          <td className="mono">{c.answeredCalls}</td>
                          <td className="mono">{c.abandonedCalls}</td>
                          <td className="mono">{c.answerRatePercent}%</td>
                          <td className="mono" style={{ color: alertS ? 'var(--err-fg)' : undefined }}>
                            {c.slaPercent}%
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            )}
          </div>
        </div>

        <div className="modal-footer" style={{ fontSize: 12, color: 'var(--muted)' }}>
          <div>
            {blockId === 'queues' && (
              <span>
                표시 <strong style={{ color: 'var(--text)' }}>{queuesList.length}개</strong> · 표시 행 합계: 대기{' '}
                <strong className="mono">{queueTotals.waiting}</strong> / 인입{' '}
                <strong className="mono">{queueTotals.entered}</strong> / 응답{' '}
                <strong className="mono">{queueTotals.answered}</strong> / 포기{' '}
                <strong className="mono">{queueTotals.abandoned}</strong>
              </span>
            )}
            {blockId === 'agents' && (
              <span>
                표시 <strong style={{ color: 'var(--text)' }}>{agentsList.length}명</strong> (전체 등록 {agentCounts.total}명 · 활동 {agentCounts.active}명)
              </span>
            )}
            {blockId === 'centers' && (
              <span>
                표시 <strong style={{ color: 'var(--text)' }}>{centersList.length}개</strong> 센터
              </span>
            )}
          </div>
          <span />
        </div>
      </div>
    </div>
  );
};
