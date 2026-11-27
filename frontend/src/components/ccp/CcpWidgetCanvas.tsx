import React, { useEffect, useMemo, useRef, useState } from 'react';
import { GripHorizontal, X } from 'lucide-react';
import {
  CcpBlockConfig,
  CcpBlockId,
  CcpCenterDetailDto,
  CcpCenterSummaryDto,
  CcpSummaryResponse,
  CcpWorkspaceConfig,
} from '../../types/portal';
import {
  CCP_BLOCK_META,
  CCP_GRID_COLS,
  CCP_MAX_H,
  CCP_MIN_H,
  CCP_MIN_W,
  clampNum,
  computeVisualLayout,
  getVisibleBlockIds,
  moveBlockInMap,
  removeBlockFromWorkspace,
  resizeBlockInMap,
} from '../../utils/ccpGridLayout';

export function formatCcpDuration(secInput: number): string {
  const s = Math.max(0, Math.floor(secInput));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
}

export function getLiveMaxWaitSec(
  c: { maxWaitTimeSec: number; maxWaitEstimatedAtMs: number; waitingCalls: number },
  nowSec: number
): number {
  if (c.waitingCalls > 0 && c.maxWaitEstimatedAtMs > 0) {
    return Math.max(c.maxWaitTimeSec, Math.floor((nowSec * 1000 - c.maxWaitEstimatedAtMs) / 1000));
  }
  return c.maxWaitTimeSec;
}

interface Props {
  workspace: CcpWorkspaceConfig;
  selectedCenter: string;
  summary: CcpSummaryResponse | null;
  centerDetail: CcpCenterDetailDto | null;
  nowSec: number;
  favoriteCustomers: string[];
  warnWaitCount: number;
  warnWaitSec: number;
  warnSla: number;
  locked?: boolean;
  allowCenterRowClick?: boolean;
  blockIdsOverride?: CcpBlockId[];
  gridContainerRef?: React.MutableRefObject<HTMLDivElement | null>;
  externalDropPreview?: { x: number; y: number; w: number; h: number } | null;
  onSelectCenter?: (customerName: string) => void;
  onUpdateWorkspace: (next: CcpWorkspaceConfig) => void;
  onBlockActivate?: (blockId: CcpBlockId) => void;
}

type DragMode = 'move' | 'resize-e' | 'resize-s' | 'resize-se';

interface DragState {
  mode: DragMode;
  id: CcpBlockId;
  startClientX: number;
  startClientY: number;
  moved: boolean;
  origX: number;
  origY: number;
  origW: number;
  origH: number;
  targetX: number;
  targetY: number;
  targetW: number;
  targetH: number;
  colPx: number;
  rowPx: number;
}

const REASON_KEYS = ['휴식', '식사', '교육', '회의', '프리뷰'];

function agentStatusPriority(statusName: string): number {
  if (statusName === 'NotReadyForNextCall') return 1;
  if (statusName.startsWith('Call')) return 2;
  if (statusName.startsWith('AfterCallWork')) return 3;
  if (statusName === 'WaitForNextCall') return 4;
  if (statusName === 'LoggedOut') return 9;
  return 5;
}

export const CcpWidgetCanvas: React.FC<Props> = ({
  workspace,
  selectedCenter,
  summary,
  centerDetail,
  nowSec,
  favoriteCustomers,
  warnWaitCount,
  warnWaitSec,
  warnSla,
  locked,
  allowCenterRowClick = false,
  blockIdsOverride,
  gridContainerRef,
  externalDropPreview,
  onSelectCenter,
  onUpdateWorkspace,
  onBlockActivate,
}) => {
  const internalGridRef = useRef<HTMLDivElement | null>(null);
  const setGridRef = (el: HTMLDivElement | null) => {
    internalGridRef.current = el;
    if (gridContainerRef) gridContainerRef.current = el;
  };

  const [drag, setDrag] = useState<DragState | null>(null);
  const dragRef = useRef<DragState | null>(null);
  dragRef.current = drag;
  const suppressClickUntilRef = useRef<number>(0);

  const isLocked = locked !== undefined ? locked : workspace.layoutLocked;

  const activeIds = useMemo(
    () => blockIdsOverride || getVisibleBlockIds(workspace.blocks),
    [blockIdsOverride, workspace.blocks]
  );

  const { rects, maxRow } = useMemo(
    () => computeVisualLayout(workspace.blocks, activeIds),
    [workspace.blocks, activeIds]
  );

  const gapPx = workspace.compactMode ? 4 : 8;
  const dragCtxRef = useRef({ workspace, activeIds, gapPx, onUpdateWorkspace, onBlockActivate });
  dragCtxRef.current = { workspace, activeIds, gapPx, onUpdateWorkspace, onBlockActivate };

  const currentCenterSummary = useMemo(() => {
    if (centerDetail?.summary) return centerDetail.summary;
    if (selectedCenter && summary) {
      return summary.centers.find((c) => c.customerName === selectedCenter) || null;
    }
    return null;
  }, [centerDetail, selectedCenter, summary]);

  const beginDrag = (e: React.PointerEvent, id: CcpBlockId, mode: DragMode) => {
    if (isLocked || e.button !== 0) return;
    const tgt = e.target as HTMLElement | null;
    if (tgt?.closest('.ccp-widget-remove-btn')) return;

    const gridEl = internalGridRef.current;
    const vr = rects.get(id);
    if (!gridEl || !vr) return;

    e.preventDefault();
    e.stopPropagation();

    const gRect = gridEl.getBoundingClientRect();
    const colPx = Math.max(16, (gRect.width - gapPx * (CCP_GRID_COLS - 1)) / CCP_GRID_COLS);
    const rowPx = Math.max(
      20,
      (gRect.height - gapPx * Math.max(0, maxRow - 1)) / Math.max(1, maxRow)
    );

    setDrag({
      mode,
      id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      moved: false,
      origX: vr.x,
      origY: vr.y,
      origW: vr.w,
      origH: vr.h,
      targetX: vr.x,
      targetY: vr.y,
      targetW: vr.w,
      targetH: vr.h,
      colPx,
      rowPx,
    });
  };

  useEffect(() => {
    if (!drag) return;
    const doc = internalGridRef.current?.ownerDocument || document;
    const win = doc.defaultView || window;

    const handleMove = (ev: PointerEvent) => {
      const cur = dragRef.current;
      if (!cur) return;
      const dist = Math.hypot(ev.clientX - cur.startClientX, ev.clientY - cur.startClientY);
      const moved = cur.moved || dist >= 4;
      const dxCells = Math.round((ev.clientX - cur.startClientX) / (cur.colPx + dragCtxRef.current.gapPx));
      const dyCells = Math.round((ev.clientY - cur.startClientY) / (cur.rowPx + dragCtxRef.current.gapPx));

      if (cur.mode === 'move') {
        const nextX = clampNum(cur.origX + dxCells, 0, CCP_GRID_COLS - cur.origW);
        const nextY = Math.max(0, cur.origY + dyCells);
        setDrag((p) => (p ? { ...p, moved, targetX: nextX, targetY: nextY } : null));
      } else {
        const nextW =
          cur.mode === 'resize-s'
            ? cur.origW
            : clampNum(cur.origW + dxCells, CCP_MIN_W, CCP_GRID_COLS - cur.origX);
        const nextH =
          cur.mode === 'resize-e'
            ? cur.origH
            : clampNum(cur.origH + dyCells, CCP_MIN_H, CCP_MAX_H);
        setDrag((p) => (p ? { ...p, moved, targetW: nextW, targetH: nextH } : null));
      }
    };

    const handleUp = () => {
      const cur = dragRef.current;
      const ctx = dragCtxRef.current;
      setDrag(null);
      if (!cur) return;
      if (cur.moved || cur.mode !== 'move') {
        suppressClickUntilRef.current = Date.now() + 300;
      }
      if (!cur.moved && cur.mode === 'move') {
        return;
      }
      if (cur.mode === 'move') {
        if (cur.targetX !== cur.origX || cur.targetY !== cur.origY) {
          ctx.onUpdateWorkspace({
            ...ctx.workspace,
            blocks: moveBlockInMap(ctx.workspace.blocks, ctx.activeIds, cur.id, cur.targetX, cur.targetY),
          });
        }
      } else if (cur.targetW !== cur.origW || cur.targetH !== cur.origH) {
        ctx.onUpdateWorkspace({
          ...ctx.workspace,
          blocks: resizeBlockInMap(ctx.workspace.blocks, ctx.activeIds, cur.id, cur.targetW, cur.targetH),
        });
      }
    };

    win.addEventListener('pointermove', handleMove);
    win.addEventListener('pointerup', handleUp);
    win.addEventListener('pointercancel', handleUp);
    return () => {
      win.removeEventListener('pointermove', handleMove);
      win.removeEventListener('pointerup', handleUp);
      win.removeEventListener('pointercancel', handleUp);
    };
  }, [Boolean(drag)]);

  // Filtered rows per block (driven exclusively by clean block detail settings)
  const filteredCenters = useMemo(() => {
    const cfg = workspace.blocks.centers;
    const list = [...(summary?.centers || [])];
    const favSet = new Set(favoriteCustomers);
    return list
      .filter((c) => {
        if (cfg.rowFilter === 'LOGGED_IN' && c.loggedInAgents <= 0) return false;
        if (cfg.rowFilter === 'TRAFFIC' && c.loggedInAgents <= 0 && c.waitingCalls <= 0 && c.enteredCalls <= 0) {
          return false;
        }
        if (cfg.rowFilter === 'ALERT') {
          const liveMax = getLiveMaxWaitSec(c, nowSec);
          const hasAlert =
            c.waitingCalls >= warnWaitCount ||
            (c.waitingCalls > 0 && liveMax >= warnWaitSec) ||
            (c.enteredCalls > 0 && c.slaPercent < warnSla);
          if (!hasAlert) return false;
        }
        if (cfg.rowFilter === 'FAVORITES' && !favSet.has(c.customerName)) return false;
        return true;
      })
      .sort((a, b) => b.waitingCalls - a.waitingCalls || b.loggedInAgents - a.loggedInAgents || a.customerName.localeCompare(b.customerName, 'ko'));
  }, [summary, workspace.blocks.centers, favoriteCustomers, nowSec, warnWaitCount, warnWaitSec, warnSla]);

  const filteredQueues = useMemo(() => {
    const cfg = workspace.blocks.queues;
    return [...(centerDetail?.queues || [])]
      .filter((item) => {
        if (cfg.rowFilter === 'ACTIVE_ONLY' && item.waitingCalls <= 0 && item.enteredCalls <= 0) return false;
        if (cfg.rowFilter === 'RSI_ONLY' && !item.objectType.toLowerCase().includes('route')) return false;
        if (cfg.rowFilter === 'VQ_ONLY' && !item.objectType.toLowerCase().includes('virt')) return false;
        return true;
      })
      .sort((a, b) => b.waitingCalls - a.waitingCalls || b.enteredCalls - a.enteredCalls);
  }, [centerDetail, workspace.blocks.queues]);

  const filteredAgents = useMemo(() => {
    const cfg = workspace.blocks.agents;
    return [...(centerDetail?.agents || [])]
      .filter((a) => {
        if (cfg.rowFilter === 'ACTIVE' && a.statusName === 'LoggedOut') return false;
        if (cfg.rowFilter === 'WAIT' && a.statusName !== 'WaitForNextCall') return false;
        if (cfg.rowFilter === 'CALL' && !a.statusName.startsWith('Call')) return false;
        if (cfg.rowFilter === 'ACW' && !a.statusName.startsWith('AfterCallWork')) return false;
        if (cfg.rowFilter === 'NR' && a.statusName !== 'NotReadyForNextCall') return false;
        return true;
      })
      .sort(
        (a, b) =>
          agentStatusPriority(a.statusName) - agentStatusPriority(b.statusName) ||
          (a.name || a.employeeId).localeCompare(b.name || b.employeeId, 'ko')
      );
  }, [centerDetail, workspace.blocks.agents]);

  const fontFor = (b: CcpBlockConfig) => b.fontSizePx || workspace.fontSizePx || 12;

  const renderChromeHeader = (b: CcpBlockConfig) => {
    const title = CCP_BLOCK_META[b.id].title;
    if (isLocked) {
      return !b.hideTitleBar ? <div className="ccp-widget-hover-title">{title}</div> : null;
    }
    return (
      <div
        className="ccp-widget-titlebar"
        onPointerDown={(e) => beginDrag(e, b.id, 'move')}
        title="드래그하여 이동 · 클릭하여 세부 설정"
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 4, minWidth: 0 }}>
          <GripHorizontal size={12} style={{ color: 'var(--muted)', flexShrink: 0 }} />
          <span className="ccp-block-title">{title}</span>
          {b.hideTitleBar && (
            <span style={{ fontSize: '0.85em', color: 'var(--muted)' }}>(보기시 숨김)</span>
          )}
        </div>
        <button
          type="button"
          className="ccp-widget-remove-btn"
          onClick={(e) => {
            e.stopPropagation();
            onUpdateWorkspace({
              ...workspace,
              blocks: removeBlockFromWorkspace(workspace.blocks, b.id),
            });
          }}
          title="위젯에서 제거"
        >
          <X size={12} />
        </button>
      </div>
    );
  };

  const renderResizeHandles = (id: CcpBlockId) =>
    isLocked ? null : (
      <>
        <div className="ccp-resize-e" onPointerDown={(e) => beginDrag(e, id, 'resize-e')} />
        <div className="ccp-resize-s" onPointerDown={(e) => beginDrag(e, id, 'resize-s')} />
        <div className="ccp-resize-se" onPointerDown={(e) => beginDrag(e, id, 'resize-se')} />
      </>
    );

  const cs = currentCenterSummary;
  const gt = summary?.globalTotals;

  const renderBlockBody = (b: CcpBlockConfig): React.ReactNode => {
    const col = b.columns;
    const isOn = (k: string, def = true) => (col[k] !== undefined ? Boolean(col[k]) : def);

    if (b.id === 'kpi') {
      const waitCalls = cs ? cs.waitingCalls : (gt?.totalWaitingCalls ?? 0);
      const maxWait = cs ? getLiveMaxWaitSec(cs, nowSec) : (gt?.maxWaitTimeSec ?? 0);
      const loggedIn = cs ? cs.loggedInAgents : (gt?.totalLoggedInAgents ?? 0);
      const waitAg = cs ? cs.waitAgents : (gt?.totalWaitAgents ?? 0);
      const onCall = cs ? cs.onCallAgents : (gt?.totalOnCallAgents ?? 0);
      const acw = cs ? cs.acwAgents : (gt?.totalAcwAgents ?? 0);
      const nr = cs ? cs.notReadyAgents : (gt?.totalNotReadyAgents ?? 0);
      const entered = cs ? cs.enteredCalls : (gt?.totalEnteredCalls ?? 0);
      const answered = cs ? cs.answeredCalls : (gt?.totalAnsweredCalls ?? 0);
      const abandoned = cs ? cs.abandonedCalls : (gt?.totalAbandonedCalls ?? 0);
      const slaVal = cs ? cs.slaPercent : (gt?.avgSlaPercent ?? 0);

      const cards: React.ReactNode[] = [];
      if (isOn('waiting')) {
        cards.push(
          <div className="kpi-card" key="waiting">
            <span className="kpi-label">대기호</span>
            <span className="kpi-value mono" style={{ color: waitCalls >= warnWaitCount ? 'var(--err-fg)' : 'var(--oxe)' }}>
              {waitCalls}
            </span>
          </div>
        );
      }
      if (isOn('maxWait')) {
        cards.push(
          <div className="kpi-card" key="maxWait">
            <span className="kpi-label">최장대기</span>
            <span className="kpi-value mono" style={{ color: waitCalls > 0 && maxWait >= warnWaitSec ? 'var(--err-fg)' : undefined }}>
              {formatCcpDuration(maxWait)}
            </span>
          </div>
        );
      }
      if (isOn('agentsOnline')) {
        cards.push(
          <div className="kpi-card" key="agentsOnline">
            <span className="kpi-label">로그인 / 대기</span>
            <span className="kpi-value mono">{loggedIn} / {waitAg}</span>
          </div>
        );
      }
      if (isOn('agentsBreakdown')) {
        cards.push(
          <div className="kpi-card" key="agentsBreakdown">
            <span className="kpi-label">통화 / 후처리 / 이석</span>
            <span className="kpi-value mono">{onCall} / {acw} / {nr}</span>
          </div>
        );
      }
      if (isOn('callsToday')) {
        cards.push(
          <div className="kpi-card" key="callsToday">
            <span className="kpi-label">인입 / 응답 / 포기</span>
            <span className="kpi-value mono">{entered} / {answered} / {abandoned}</span>
          </div>
        );
      }
      if (isOn('sla')) {
        cards.push(
          <div className="kpi-card" key="sla">
            <span className="kpi-label">SLA</span>
            <span className="kpi-value mono" style={{ color: entered > 0 && slaVal < warnSla ? 'var(--err-fg)' : 'var(--primary)' }}>
              {slaVal}%
            </span>
          </div>
        );
      }

      return (
        <div className="ccp-widget-body">
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(76px, 1fr))',
              gap: '0.25em',
              flex: 1,
            }}
          >
            {cards.length > 0 ? cards : <div style={{ color: 'var(--muted)' }}>선택된 KPI 없음</div>}
          </div>
        </div>
      );
    }

    if (b.id === 'centers') {
      const show = {
        customerName: isOn('customerName', true),
        primaryAgentGroup: isOn('primaryAgentGroup', true),
        loggedInAgents: isOn('loggedInAgents', true),
        waitAgents: isOn('waitAgents', true),
        onCallAgents: isOn('onCallAgents', true),
        acwAgents: isOn('acwAgents', true),
        notReadyAgents: isOn('notReadyAgents', true),
        reasonDetail: isOn('reasonDetail', true),
        waitingCalls: isOn('waitingCalls', true),
        maxWait: isOn('maxWait', true),
        enteredCalls: isOn('enteredCalls', true),
        answeredCalls: isOn('answeredCalls', true),
        abandonedCalls: isOn('abandonedCalls', true),
        answerRate: isOn('answerRate', true),
        sla: isOn('sla', true),
      };
      const colSpan = Math.max(1, Object.values(show).filter(Boolean).length);

      return (
        <div className="ccp-widget-body">
          <div className="table-wrap">
            <table className="data-table centered">
              <thead>
                <tr>
                  {show.customerName && <th>센터명</th>}
                  {show.primaryAgentGroup && <th>대표그룹</th>}
                  {show.loggedInAgents && <th>로그인</th>}
                  {show.waitAgents && <th>대기</th>}
                  {show.onCallAgents && <th>통화</th>}
                  {show.acwAgents && <th>후처리</th>}
                  {show.notReadyAgents && <th>총이석</th>}
                  {show.reasonDetail && <th>휴/식/교/회/프</th>}
                  {show.waitingCalls && <th>대기호</th>}
                  {show.maxWait && <th>최장대기</th>}
                  {show.enteredCalls && <th>인입</th>}
                  {show.answeredCalls && <th>응답</th>}
                  {show.abandonedCalls && <th>포기</th>}
                  {show.answerRate && <th>응답률</th>}
                  {show.sla && <th>SLA</th>}
                </tr>
              </thead>
              <tbody>
                {filteredCenters.length === 0 ? (
                  <tr>
                    <td colSpan={colSpan} style={{ color: 'var(--muted)', padding: 12 }}>
                      해당 센터 없음
                    </td>
                  </tr>
                ) : (
                  filteredCenters.map((c: CcpCenterSummaryDto) => {
                    const liveMax = getLiveMaxWaitSec(c, nowSec);
                    const alertW = c.waitingCalls >= warnWaitCount;
                    const alertT = c.waitingCalls > 0 && liveMax >= warnWaitSec;
                    const alertS = c.enteredCalls > 0 && c.slaPercent < warnSla;
                    const reasonStr = REASON_KEYS.map((k) => c.reasonCounts?.[k] ?? 0).join('/');
                    return (
                      <tr
                        key={c.customerName}
                        style={{ cursor: allowCenterRowClick ? 'pointer' : undefined }}
                        onClick={
                          allowCenterRowClick && onSelectCenter
                            ? () => onSelectCenter(c.customerName)
                            : undefined
                        }
                      >
                        {show.customerName && (
                          <td style={{ fontWeight: 700, textAlign: 'left', whiteSpace: 'nowrap' }}>
                            {c.customerName}
                          </td>
                        )}
                        {show.primaryAgentGroup && <td className="mono">{c.primaryAgentGroup || '-'}</td>}
                        {show.loggedInAgents && <td className="mono" style={{ fontWeight: 700 }}>{c.loggedInAgents}</td>}
                        {show.waitAgents && <td className="mono" style={{ color: 'var(--primary)', fontWeight: 700 }}>{c.waitAgents}</td>}
                        {show.onCallAgents && <td className="mono">{c.onCallAgents}</td>}
                        {show.acwAgents && <td className="mono">{c.acwAgents}</td>}
                        {show.notReadyAgents && <td className="mono">{c.notReadyAgents}</td>}
                        {show.reasonDetail && <td className="mono" style={{ color: 'var(--muted)' }}>{reasonStr}</td>}
                        {show.waitingCalls && (
                          <td className="mono" style={{ fontWeight: 800, color: alertW ? 'var(--err-fg)' : undefined }}>
                            {c.waitingCalls}
                          </td>
                        )}
                        {show.maxWait && (
                          <td className="mono" style={{ color: alertT ? 'var(--err-fg)' : undefined }}>
                            {formatCcpDuration(liveMax)}
                          </td>
                        )}
                        {show.enteredCalls && <td className="mono">{c.enteredCalls}</td>}
                        {show.answeredCalls && <td className="mono">{c.answeredCalls}</td>}
                        {show.abandonedCalls && <td className="mono">{c.abandonedCalls}</td>}
                        {show.answerRate && <td className="mono">{c.answerRatePercent}%</td>}
                        {show.sla && (
                          <td className="mono" style={{ color: alertS ? 'var(--err-fg)' : undefined }}>
                            {c.slaPercent}%
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      );
    }

    if (b.id === 'queues') {
      const show = {
        objectType: isOn('objectType', true),
        objectId: isOn('objectId', false),
        label: isOn('label', true),
        waitingCalls: isOn('waitingCalls', true),
        maxWait: isOn('maxWait', true),
        enteredCalls: isOn('enteredCalls', true),
        answeredCalls: isOn('answeredCalls', true),
        abandonedCalls: isOn('abandonedCalls', true),
        answerRate: isOn('answerRate', false),
        sla: isOn('sla', true),
      };
      const colSpan = Math.max(1, Object.values(show).filter(Boolean).length);

      return (
        <div className="ccp-widget-body">
          {!selectedCenter ? (
            <div style={{ color: 'var(--muted)', padding: 10 }}>센터를 선택하면 큐 현황을 표시합니다.</div>
          ) : (
            <div className="table-wrap">
              <table className="data-table centered">
                <thead>
                  <tr>
                    {show.objectType && <th>구분</th>}
                    {show.objectId && <th>ID</th>}
                    {show.label && <th>오브젝트</th>}
                    {show.waitingCalls && <th>대기호</th>}
                    {show.maxWait && <th>최장대기</th>}
                    {show.enteredCalls && <th>인입</th>}
                    {show.answeredCalls && <th>응답</th>}
                    {show.abandonedCalls && <th>포기</th>}
                    {show.answerRate && <th>응답률</th>}
                    {show.sla && <th>SLA</th>}
                  </tr>
                </thead>
                <tbody>
                  {filteredQueues.length === 0 ? (
                    <tr>
                      <td colSpan={colSpan} style={{ color: 'var(--muted)', padding: 10 }}>
                        큐 데이터 없음
                      </td>
                    </tr>
                  ) : (
                    filteredQueues.map((q) => (
                      <tr key={`${q.objectType}:${q.objectId}`}>
                        {show.objectType && <td><span className="chip">{q.objectType}</span></td>}
                        {show.objectId && <td className="mono">{q.objectId}</td>}
                        {show.label && <td className="mono" style={{ textAlign: 'left', whiteSpace: 'nowrap' }}>{q.label || q.objectId}</td>}
                        {show.waitingCalls && (
                          <td className="mono" style={{ fontWeight: 700, color: q.waitingCalls >= warnWaitCount ? 'var(--err-fg)' : undefined }}>
                            {q.waitingCalls}
                          </td>
                        )}
                        {show.maxWait && <td className="mono">{formatCcpDuration(q.maxWaitTimeSec)}</td>}
                        {show.enteredCalls && <td className="mono">{q.enteredCalls}</td>}
                        {show.answeredCalls && <td className="mono">{q.answeredCalls}</td>}
                        {show.abandonedCalls && <td className="mono">{q.abandonedCalls}</td>}
                        {show.answerRate && <td className="mono">{q.answerRatePercent}%</td>}
                        {show.sla && <td className="mono">{q.serviceFactorPercent}%</td>}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      );
    }

    if (b.id === 'agents') {
      const show = {
        employeeId: isOn('employeeId', true),
        name: isOn('name', true),
        loginId: isOn('loginId', false),
        placeDn: isOn('placeDn', false),
        groups: isOn('groups', false),
        status: isOn('status', true),
        duration: isOn('duration', true),
      };
      const colSpan = Math.max(1, Object.values(show).filter(Boolean).length);
      const fallback = colSpan === 0;

      return (
        <div className="ccp-widget-body">
          {!selectedCenter ? (
            <div style={{ color: 'var(--muted)', padding: 10 }}>센터를 선택하면 상담원 상태를 표시합니다.</div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    {show.employeeId && <th>사번</th>}
                    {(show.name || fallback) && <th>이름</th>}
                    {show.loginId && <th>Login</th>}
                    {show.placeDn && <th>Place/DN</th>}
                    {show.groups && <th>그룹</th>}
                    {(show.status || fallback) && <th>상태</th>}
                    {show.duration && <th>지속시간</th>}
                  </tr>
                </thead>
                <tbody>
                  {filteredAgents.length === 0 ? (
                    <tr>
                      <td colSpan={Math.max(2, colSpan)} style={{ textAlign: 'center', color: 'var(--muted)', padding: 12 }}>
                        표시할 상담원 없음
                      </td>
                    </tr>
                  ) : (
                    filteredAgents.map((a) => {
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
                          {show.employeeId && <td className="mono">{a.employeeId}</td>}
                          {(show.name || fallback) && (
                            <td style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{a.name}</td>
                          )}
                          {show.loginId && <td className="mono">{a.loginId || '-'}</td>}
                          {show.placeDn && <td className="mono">{a.placeId || a.dnId || '-'}</td>}
                          {show.groups && (
                            <td style={{ color: 'var(--muted)', whiteSpace: 'nowrap' }}>
                              {(a.agentGroups || []).join(', ') || '-'}
                            </td>
                          )}
                          {(show.status || fallback) && (
                            <td>
                              <span className={`pill ${pillCls}`}>
                                {a.statusLabelKo}
                                {a.reasonLabelKo ? ` (${a.reasonLabelKo})` : ''}
                              </span>
                            </td>
                          )}
                          {show.duration && (
                            <td className="mono" style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>
                              {a.stateChangedAtEpoch > 0 ? formatCcpDuration(dur) : '-'}
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      );
    }

    if (b.id === 'calls') {
      const cards: React.ReactNode[] = [];
      if (cs) {
        if (isOn('entered')) cards.push(<div className="kpi-card" key="entered"><span className="kpi-label">인입</span><span className="kpi-value mono">{cs.enteredCalls}</span></div>);
        if (isOn('answered')) cards.push(<div className="kpi-card" key="answered"><span className="kpi-label">응답</span><span className="kpi-value mono">{cs.answeredCalls} ({cs.answerRatePercent}%)</span></div>);
        if (isOn('abandoned')) cards.push(<div className="kpi-card" key="abandoned"><span className="kpi-label">포기</span><span className="kpi-value mono">{cs.abandonedCalls} ({cs.abandonRatePercent}%)</span></div>);
        if (isOn('aht')) cards.push(<div className="kpi-card" key="aht"><span className="kpi-label">AHT</span><span className="kpi-value mono">{formatCcpDuration(cs.ahtSeconds)}</span></div>);
      }

      return (
        <div className="ccp-widget-body">
          {!cs ? (
            <div style={{ color: 'var(--muted)', padding: 10 }}>센터를 선택하면 콜 통계를 표시합니다.</div>
          ) : (
            <>
              {cards.length > 0 && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(84px, 1fr))', gap: '0.25em', flex: 1 }}>
                  {cards}
                </div>
              )}
              {isOn('detailFooter') && (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', color: 'var(--muted)', fontSize: '0.88em' }}>
                  <span>IB {cs.inboundCalls}</span>
                  <span>· OB {cs.outboundCalls}</span>
                  <span>· 통화 {formatCcpDuration(cs.inboundTalkTimeSec)}</span>
                  <span>· 후처리 {formatCcpDuration(cs.workTimeSec)}</span>
                </div>
              )}
            </>
          )}
        </div>
      );
    }

    // sla block
    return (
      <div className="ccp-widget-body">
        {!cs ? (
          <div style={{ color: 'var(--muted)', padding: 10 }}>센터를 선택하면 SLA를 표시합니다.</div>
        ) : (
          <>
            {isOn('slaGauge') && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span
                  className="mono"
                  style={{
                    fontSize: '1.6em',
                    fontWeight: 800,
                    color: cs.enteredCalls > 0 && cs.slaPercent < warnSla ? 'var(--err-fg)' : 'var(--oxe)',
                  }}
                >
                  {cs.slaPercent}%
                </span>
                <div style={{ flex: 1, height: 8, borderRadius: 99, background: 'var(--surface-alt)', overflow: 'hidden', border: '1px solid var(--border)' }}>
                  <div
                    style={{
                      width: `${Math.min(100, Math.max(0, cs.slaPercent))}%`,
                      height: '100%',
                      background: cs.enteredCalls > 0 && cs.slaPercent < warnSla ? 'var(--err-fg)' : 'var(--oxe)',
                    }}
                  />
                </div>
              </div>
            )}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2em' }}>
              {isOn('alertWaiting') && (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>대기호 ({warnWaitCount}+)</span>
                  <span className={`pill ${cs.waitingCalls >= warnWaitCount ? 'err' : 'ok'}`}>
                    {cs.waitingCalls}콜
                  </span>
                </div>
              )}
              {isOn('alertWaitTime') && (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>최장대기 ({warnWaitSec}s+)</span>
                  <span className={`pill ${getLiveMaxWaitSec(cs, nowSec) >= warnWaitSec && cs.waitingCalls > 0 ? 'err' : 'ok'}`}>
                    {getLiveMaxWaitSec(cs, nowSec)}초
                  </span>
                </div>
              )}
              {isOn('alertSla') && (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>SLA ({warnSla}% 미만)</span>
                  <span className={`pill ${cs.enteredCalls > 0 && cs.slaPercent < warnSla ? 'err' : 'ok'}`}>
                    {cs.enteredCalls > 0 && cs.slaPercent < warnSla ? '미달' : '정상'}
                  </span>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    );
  };

  if (activeIds.length === 0) {
    return (
      <div
        ref={setGridRef}
        className="card"
        style={{
          flex: 1,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'var(--muted)',
          position: 'relative',
        }}
      >
        {externalDropPreview ? (
          <div style={{ color: 'var(--primary)', fontWeight: 700 }}>여기에 놓아 지표를 배치하세요</div>
        ) : (
          <div>{isLocked ? '배치된 지표가 없습니다. 잠금 해제 후 지표를 추가하세요.' : '아래 목록에서 추가할 지표를 클릭하거나 여기로 드래그하세요.'}</div>
        )}
      </div>
    );
  }

  return (
    <div
      ref={setGridRef}
      className="ccp-widget-grid"
      style={{
        gap: gapPx,
        gridTemplateRows: workspace.fillWindow ? `repeat(${maxRow}, minmax(16px, 1fr))` : undefined,
        gridAutoRows: workspace.fillWindow ? undefined : '40px',
      }}
    >
      {drag && (
        <div
          className="ccp-drop-ghost"
          style={{
            gridColumn: `${drag.targetX + 1} / span ${drag.targetW}`,
            gridRow: `${drag.targetY + 1} / span ${drag.targetH}`,
          }}
        >
          {drag.mode === 'move'
            ? `${drag.targetX + 1}열, ${drag.targetY + 1}행`
            : `${drag.targetW} × ${drag.targetH}`}
        </div>
      )}

      {externalDropPreview && (
        <div
          className="ccp-drop-ghost"
          style={{
            gridColumn: `${externalDropPreview.x + 1} / span ${externalDropPreview.w}`,
            gridRow: `${externalDropPreview.y + 1} / span ${externalDropPreview.h}`,
          }}
        >
          여기에 추가 ({externalDropPreview.w}×{externalDropPreview.h})
        </div>
      )}

      {activeIds.map((id) => {
        const b = workspace.blocks[id];
        const vr = rects.get(id) || { x: b.x, y: b.y, w: b.w, h: b.h };
        const isDragging = drag?.id === id;
        return (
          <div
            key={id}
            className={`ccp-widget-card ${isLocked ? 'is-locked' : 'is-editable'} ${isDragging ? 'is-dragging' : ''}`}
            style={
              {
                gridColumn: `${vr.x + 1} / span ${vr.w}`,
                gridRow: `${vr.y + 1} / span ${vr.h}`,
                '--ccp-font': `${fontFor(b)}px`,
              } as React.CSSProperties
            }
            onClick={
              !isLocked
                ? (e) => {
                    if (Date.now() < suppressClickUntilRef.current) return;
                    const tgt = e.target as HTMLElement | null;
                    if (tgt?.closest('.ccp-widget-remove-btn, .ccp-resize-e, .ccp-resize-s, .ccp-resize-se')) {
                      return;
                    }
                    onBlockActivate?.(id);
                  }
                : undefined
            }
            onDoubleClick={
              !isLocked
                ? (e) => {
                    e.stopPropagation();
                    onBlockActivate?.(id);
                  }
                : undefined
            }
          >
            {renderChromeHeader(b)}
            {renderBlockBody(b)}
            {renderResizeHandles(id)}
          </div>
        );
      })}
    </div>
  );
};
