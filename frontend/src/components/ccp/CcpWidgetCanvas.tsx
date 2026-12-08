import React, { useEffect, useMemo, useRef, useState } from 'react';
import { GripHorizontal, Maximize2, X } from 'lucide-react';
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
  CCP_CANVAS_DEFAULT_H,
  CCP_CANVAS_DEFAULT_W,
  PixelRect,
  ResizeHandle,
  computeCoupledResize,
  computeDetachedLockLayout,
  computeWhitespacePreservingScale,
  estimateLockToEditCardsDeltaH,
  getVisibleBlockIds,
  removeBlockFromWorkspace,
  resolvePixelOverlaps,
  snapMoveRect,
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
  layoutMode?: 'free' | 'portal-grid';
  locked?: boolean;
  detachedCompact?: boolean;
  allowCenterRowClick?: boolean;
  blockIdsOverride?: CcpBlockId[];
  gridContainerRef?: React.MutableRefObject<HTMLDivElement | null>;
  externalDropPreview?: { x: number; y: number; w: number; h: number } | null;
  onStageResize?: (size: { w: number; h: number }) => void;
  onSelectCenter?: (customerName: string) => void;
  onUpdateWorkspace: (next: CcpWorkspaceConfig) => void;
  onBlockActivate?: (blockId: CcpBlockId) => void;
  onExpandBlock?: (blockId: 'centers' | 'queues' | 'agents') => void;
}

interface InteractionState {
  kind: 'move' | ResizeHandle;
  id: CcpBlockId;
  startClientX: number;
  startClientY: number;
  moved: boolean;
  origAll: Partial<Record<CcpBlockId, PixelRect>>;
  curAll: Partial<Record<CcpBlockId, PixelRect>>;
  guideX: number | null;
  guideY: number | null;
  scaleX: number;
  scaleY: number;
  canvasW: number;
  canvasH: number;
}

const ALL_RESIZE_HANDLES: ResizeHandle[] = ['n', 's', 'e', 'w', 'nw', 'ne', 'sw', 'se'];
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
  layoutMode = 'free',
  locked,
  detachedCompact = false,
  allowCenterRowClick = false,
  blockIdsOverride,
  gridContainerRef,
  externalDropPreview,
  onStageResize,
  onSelectCenter,
  onUpdateWorkspace,
  onBlockActivate,
  onExpandBlock,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const setStageRef = (el: HTMLDivElement | null) => {
    stageRef.current = el;
    if (gridContainerRef) gridContainerRef.current = el;
  };

  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({
    w: CCP_CANVAS_DEFAULT_W,
    h: CCP_CANVAS_DEFAULT_H,
  });
  const [inter, setInter] = useState<InteractionState | null>(null);
  const interRef = useRef<InteractionState | null>(null);
  interRef.current = inter;
  const suppressClickUntilRef = useRef<number>(0);

  const isLocked = locked !== undefined ? locked : workspace.layoutLocked;
  const activeIds = useMemo(
    () => blockIdsOverride || getVisibleBlockIds(workspace.blocks),
    [blockIdsOverride, workspace.blocks]
  );

  // Measure live stage dimensions cleanly in both main browser and PiP portal
  useEffect(() => {
    const el = stageRef.current;
    if (!el || layoutMode !== 'free') return;
    const measure = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w > 0 && h > 0) {
        setStageSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
        onStageResize?.({ w, h });
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    const win = el.ownerDocument.defaultView || window;
    win.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      win.removeEventListener('resize', measure);
    };
  }, [layoutMode, onStageResize, activeIds.length]);

  const { scaleX, scaleY } = useMemo(
    () =>
      layoutMode === 'free'
        ? computeWhitespacePreservingScale(workspace.blocks, activeIds, stageSize.w, stageSize.h)
        : { scaleX: 1, scaleY: 1 },
    [layoutMode, workspace.blocks, activeIds, stageSize.w, stageSize.h]
  );

  const lockedRenderLayout = useMemo(() => {
    if (layoutMode !== 'free' || !detachedCompact || !isLocked || activeIds.length === 0) {
      return null;
    }
    const deltaH = estimateLockToEditCardsDeltaH(
      workspace.blocks,
      activeIds,
      stageSize.w,
      stageSize.h
    );
    const layout = computeDetachedLockLayout(
      workspace.blocks,
      activeIds,
      stageSize.w,
      stageSize.h + deltaH
    );
    const sx = stageSize.w > 40 && layout.lockUsedW > 0 ? stageSize.w / layout.lockUsedW : 1;
    const sy = stageSize.h > 40 && layout.lockUsedH > 0 ? stageSize.h / layout.lockUsedH : 1;
    return { layout, sx, sy };
  }, [layoutMode, detachedCompact, isLocked, workspace.blocks, activeIds, stageSize.w, stageSize.h]);

  const interCtxRef = useRef({ workspace, activeIds, onUpdateWorkspace });
  interCtxRef.current = { workspace, activeIds, onUpdateWorkspace };

  const beginInteraction = (
    e: React.PointerEvent,
    id: CcpBlockId,
    kind: 'move' | ResizeHandle
  ) => {
    if (layoutMode !== 'free' || isLocked || e.button !== 0) return;
    const tgt = e.target as HTMLElement | null;
    if (kind === 'move' && tgt?.closest('.ccp-widget-remove-btn')) return;

    const b = workspace.blocks[id];
    if (!b) return;
    e.preventDefault();
    e.stopPropagation();

    const canvasW =
      activeIds.length > 0
        ? Math.max(1, ...activeIds.map((k) => workspace.blocks[k].x + workspace.blocks[k].w))
        : stageSize.w;
    const canvasH =
      activeIds.length > 0
        ? Math.max(1, ...activeIds.map((k) => workspace.blocks[k].y + workspace.blocks[k].h))
        : stageSize.h;

    const origAll: Partial<Record<CcpBlockId, PixelRect>> = {};
    const curAll: Partial<Record<CcpBlockId, PixelRect>> = {};
    for (const k of activeIds) {
      const kb = workspace.blocks[k];
      origAll[k] = { x: kb.x, y: kb.y, w: kb.w, h: kb.h };
      curAll[k] = { x: kb.x, y: kb.y, w: kb.w, h: kb.h };
    }

    setInter({
      kind,
      id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      moved: false,
      origAll,
      curAll,
      guideX: null,
      guideY: null,
      scaleX,
      scaleY,
      canvasW,
      canvasH,
    });
  };

  useEffect(() => {
    if (!inter) return;
    const doc = stageRef.current?.ownerDocument || document;
    const win = doc.defaultView || window;

    const handleMove = (ev: PointerEvent) => {
      const st = interRef.current;
      const ctx = interCtxRef.current;
      if (!st) return;

      const origSelf = st.origAll[st.id];
      if (!origSelf) return;

      const dist = Math.hypot(ev.clientX - st.startClientX, ev.clientY - st.startClientY);
      const moved = st.moved || dist >= 4;
      const dx = (ev.clientX - st.startClientX) / (st.scaleX || 1);
      const dy = (ev.clientY - st.startClientY) / (st.scaleY || 1);

      if (st.kind === 'move') {
        const others: PixelRect[] = ctx.activeIds
          .filter((k) => k !== st.id && st.origAll[k])
          .map((k) => st.origAll[k]!);
        const snap = snapMoveRect(
          origSelf.x + dx,
          origSelf.y + dy,
          origSelf.w,
          origSelf.h,
          others,
          st.canvasW,
          st.canvasH
        );
        setInter((p) =>
          p
            ? {
                ...p,
                moved,
                curAll: {
                  ...st.origAll,
                  [st.id]: { x: snap.x, y: snap.y, w: snap.w, h: snap.h },
                },
                guideX: snap.guideX,
                guideY: snap.guideY,
              }
            : null
        );
      } else {
        const res = computeCoupledResize(
          st.id,
          st.kind,
          st.origAll,
          ctx.activeIds,
          dx,
          dy,
          st.canvasW,
          st.canvasH
        );
        setInter((p) =>
          p
            ? {
                ...p,
                moved,
                curAll: res.rects,
                guideX: res.guideX,
                guideY: res.guideY,
              }
            : null
        );
      }
    };

    const handleUp = () => {
      const st = interRef.current;
      const ctx = interCtxRef.current;
      setInter(null);
      if (!st) return;

      if (st.moved || st.kind !== 'move') {
        suppressClickUntilRef.current = Date.now() + 300;
      }
      if (!st.moved && st.kind === 'move') return;

      const anyChanged = ctx.activeIds.some((k) => {
        const o = st.origAll[k];
        const c = st.curAll[k];
        return o && c && (o.x !== c.x || o.y !== c.y || o.w !== c.w || o.h !== c.h);
      });
      if (!anyChanged) return;

      const updatedBlocks = { ...ctx.workspace.blocks };
      for (const k of ctx.activeIds) {
        const c = st.curAll[k];
        if (c) {
          updatedBlocks[k] = {
            ...updatedBlocks[k],
            x: c.x,
            y: c.y,
            w: c.w,
            h: c.h,
          };
        }
      }
      ctx.onUpdateWorkspace({
        ...ctx.workspace,
        blocks: resolvePixelOverlaps(updatedBlocks, st.id, st.canvasW),
      });
    };

    win.addEventListener('pointermove', handleMove);
    win.addEventListener('pointerup', handleUp);
    win.addEventListener('pointercancel', handleUp);
    return () => {
      win.removeEventListener('pointermove', handleMove);
      win.removeEventListener('pointerup', handleUp);
      win.removeEventListener('pointercancel', handleUp);
    };
  }, [Boolean(inter)]);

  const currentCenterSummary = useMemo(() => {
    if (centerDetail?.summary) return centerDetail.summary;
    if (selectedCenter && summary) {
      return summary.centers.find((c) => c.customerName === selectedCenter) || null;
    }
    return null;
  }, [centerDetail, selectedCenter, summary]);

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
        onPointerDown={(e) => beginInteraction(e, b.id, 'move')}
        title="드래그하여 이동 · 클릭하여 세부 설정"
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 3, minWidth: 0 }}>
          <GripHorizontal size={detachedCompact ? 10 : 12} style={{ color: 'var(--muted)', flexShrink: 0 }} />
          <span className="ccp-block-title">{title}</span>
          {b.hideTitleBar && (
            <span style={{ fontSize: '0.85em', color: 'var(--muted)', flexShrink: 0 }}>(숨김)</span>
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
          <X size={detachedCompact ? 10 : 12} />
        </button>
      </div>
    );
  };

  const renderResizeHandles = (id: CcpBlockId) =>
    isLocked || layoutMode !== 'free'
      ? null
      : ALL_RESIZE_HANDLES.map((h) => (
          <div
            key={h}
            className={`ccp-rh-${h}`}
            onPointerDown={(e) => beginInteraction(e, id, h)}
          />
        ));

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
      const waitAlert = waitCalls >= warnWaitCount;
      const maxWaitAlert = waitCalls > 0 && maxWait >= warnWaitSec;
      const slaAlert = entered > 0 && slaVal < warnSla;

      if (isOn('waiting')) {
        cards.push(
          <div className={`kpi-card ${waitAlert ? 'is-alert' : 'is-oxe'}`} key="waiting">
            <span className="kpi-label">대기호</span>
            <span className="kpi-value mono" style={{ color: waitAlert ? 'var(--err-fg)' : 'var(--oxe)' }}>
              {waitCalls}
            </span>
          </div>
        );
      }
      if (isOn('maxWait')) {
        cards.push(
          <div className={`kpi-card ${maxWaitAlert ? 'is-alert' : 'is-indigo'}`} key="maxWait">
            <span className="kpi-label">최장대기</span>
            <span className="kpi-value mono" style={{ color: maxWaitAlert ? 'var(--err-fg)' : undefined }}>
              {formatCcpDuration(maxWait)}
            </span>
          </div>
        );
      }
      if (isOn('agentsOnline')) {
        cards.push(
          <div className="kpi-card is-ok" key="agentsOnline">
            <span className="kpi-label">로그인/대기</span>
            <span className="kpi-value mono">{loggedIn} / {waitAg}</span>
          </div>
        );
      }
      if (isOn('agentsBreakdown')) {
        cards.push(
          <div className="kpi-card is-warn" key="agentsBreakdown">
            <span className="kpi-label">통화/후처리/이석</span>
            <span className="kpi-value mono">{onCall} / {acw} / {nr}</span>
          </div>
        );
      }
      if (isOn('callsToday')) {
        cards.push(
          <div className="kpi-card is-indigo" key="callsToday">
            <span className="kpi-label">인입/응답/포기</span>
            <span className="kpi-value mono">{entered} / {answered} / {abandoned}</span>
          </div>
        );
      }
      if (isOn('sla')) {
        cards.push(
          <div className={`kpi-card ${slaAlert ? 'is-alert' : 'is-primary'}`} key="sla">
            <span className="kpi-label">SLA</span>
            <span className="kpi-value mono" style={{ color: slaAlert ? 'var(--err-fg)' : 'var(--primary)' }}>
              {slaVal}%
            </span>
          </div>
        );
      }

      return (
        <div className="ccp-widget-body">
          <div className="ccp-kpi-flow">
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
                  {show.customerName && <th style={{ textAlign: 'left' }}>센터명</th>}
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
                            ? (e) => {
                                e.stopPropagation();
                                onSelectCenter(c.customerName);
                              }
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
                    {show.label && <th style={{ textAlign: 'left' }}>오브젝트</th>}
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
        if (isOn('entered')) cards.push(<div className="kpi-card is-indigo" key="entered"><span className="kpi-label">인입</span><span className="kpi-value mono">{cs.enteredCalls}</span></div>);
        if (isOn('answered')) cards.push(<div className="kpi-card is-ok" key="answered"><span className="kpi-label">응답</span><span className="kpi-value mono">{cs.answeredCalls} ({cs.answerRatePercent}%)</span></div>);
        if (isOn('abandoned')) cards.push(<div className={`kpi-card ${cs.abandonedCalls > 0 ? 'is-warn' : ''}`} key="abandoned"><span className="kpi-label">포기</span><span className="kpi-value mono">{cs.abandonedCalls} ({cs.abandonRatePercent}%)</span></div>);
        if (isOn('aht')) cards.push(<div className="kpi-card is-oxe" key="aht"><span className="kpi-label">AHT</span><span className="kpi-value mono">{formatCcpDuration(cs.ahtSeconds)}</span></div>);
      }

      return (
        <div className="ccp-widget-body">
          {!cs ? (
            <div style={{ color: 'var(--muted)', padding: 10 }}>센터를 선택하면 콜 통계를 표시합니다.</div>
          ) : (
            <>
              {cards.length > 0 && (
                <div className="ccp-kpi-flow">
                  {cards}
                </div>
              )}
              {isOn('detailFooter') && (
                <div className="ccp-detail-footer-chips">
                  <span className="chip">IB {cs.inboundCalls}</span>
                  <span className="chip">OB {cs.outboundCalls}</span>
                  <span className="chip">통화 {formatCcpDuration(cs.inboundTalkTimeSec)}</span>
                  <span className="chip">후처리 {formatCcpDuration(cs.workTimeSec)}</span>
                </div>
              )}
            </>
          )}
        </div>
      );
    }

    const slaWarning = Boolean(cs && cs.enteredCalls > 0 && cs.slaPercent < warnSla);
    return (
      <div className="ccp-widget-body">
        {!cs ? (
          <div style={{ color: 'var(--muted)', padding: 10 }}>센터를 선택하면 SLA를 표시합니다.</div>
        ) : (
          <>
            {isOn('slaGauge') && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span
                  className="mono"
                  style={{
                    fontSize: '1.6em',
                    fontWeight: 800,
                    fontVariantNumeric: 'tabular-nums',
                    color: slaWarning ? 'var(--err-fg)' : 'var(--oxe)',
                  }}
                >
                  {cs.slaPercent}%
                </span>
                <div className="ccp-sla-track">
                  <div
                    className={`ccp-sla-fill ${slaWarning ? 'is-alert' : ''}`}
                    style={{
                      width: `${Math.min(100, Math.max(0, cs.slaPercent))}%`,
                    }}
                  />
                </div>
              </div>
            )}
            <div className="ccp-sla-metrics-list">
              {isOn('alertWaiting') && (
                <div className={`ccp-sla-metric-row ${cs.waitingCalls >= warnWaitCount ? 'is-alert' : ''}`}>
                  <span>대기호 ({warnWaitCount}+)</span>
                  <span className={`pill ${cs.waitingCalls >= warnWaitCount ? 'err' : 'ok'}`}>
                    {cs.waitingCalls}콜
                  </span>
                </div>
              )}
              {isOn('alertWaitTime') && (
                <div
                  className={`ccp-sla-metric-row ${
                    getLiveMaxWaitSec(cs, nowSec) >= warnWaitSec && cs.waitingCalls > 0 ? 'is-alert' : ''
                  }`}
                >
                  <span>최장대기 ({warnWaitSec}s+)</span>
                  <span className={`pill ${getLiveMaxWaitSec(cs, nowSec) >= warnWaitSec && cs.waitingCalls > 0 ? 'err' : 'ok'}`}>
                    {getLiveMaxWaitSec(cs, nowSec)}초
                  </span>
                </div>
              )}
              {isOn('alertSla') && (
                <div className={`ccp-sla-metric-row ${slaWarning ? 'is-alert' : ''}`}>
                  <span>SLA ({warnSla}% 미만)</span>
                  <span className={`pill ${slaWarning ? 'err' : 'ok'}`}>
                    {slaWarning ? '미달' : '정상'}
                  </span>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    );
  };

  const isExpandablePortalBlock = (id: CcpBlockId): id is 'centers' | 'queues' | 'agents' => {
    if (!onExpandBlock) return false;
    if (!selectedCenter) return id === 'centers';
    return id === 'queues' || id === 'agents';
  };

  const renderPortalHeader = (id: CcpBlockId) => {
    const title = CCP_BLOCK_META[id].title;
    const expandable = isExpandablePortalBlock(id);
    let rightMeta = '';
    if (id === 'centers') {
      rightMeta = `${filteredCenters.length}개 센터`;
    } else if (id === 'queues') {
      rightMeta = `${filteredQueues.length}개`;
    } else if (id === 'agents') {
      rightMeta = `활동 ${filteredAgents.length}명`;
    } else if (id === 'calls' && cs) {
      rightMeta = `IB ${cs.inboundCalls} · OB ${cs.outboundCalls}`;
    } else if (id === 'sla' && cs) {
      rightMeta = `목표 ${warnSla}%`;
    }
    return (
      <div
        className="ccp-portal-card-head"
        onClick={
          expandable
            ? (e) => {
                e.stopPropagation();
                onExpandBlock?.(id);
              }
            : undefined
        }
        title={expandable ? '클릭하여 팝업창에서 크게 보기' : undefined}
      >
        <span className="ccp-portal-card-title">{title}</span>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          {rightMeta && <span className="ccp-portal-card-meta">{rightMeta}</span>}
          {expandable && (
            <button
              type="button"
              className="ccp-portal-expand-btn"
              onClick={(e) => {
                e.stopPropagation();
                onExpandBlock?.(id);
              }}
              title="팝업창에서 크게 보기"
            >
              <Maximize2 size={11} />
              <span>크게 보기</span>
            </button>
          )}
        </div>
      </div>
    );
  };

  // Fixed responsive CSS Grid mode for the main portal CCP tab
  if (layoutMode === 'portal-grid') {
    const portalGridMap: Record<CcpBlockId, { col: string; row: string }> = {
      kpi: { col: '1 / span 12', row: '1' },
      centers: { col: '1 / span 12', row: '2' },
      queues: { col: '1 / span 6', row: '2' },
      agents: { col: '7 / span 6', row: '2' },
      calls: { col: '1 / span 6', row: '3' },
      sla: { col: '7 / span 6', row: '3' },
    };

    const handlePortalCardClick = (e: React.MouseEvent, id: 'centers' | 'queues' | 'agents') => {
      // Ignore clicks while selecting text
      const sel = window.getSelection();
      if (sel && sel.toString().trim().length > 0) return;

      const tgt = e.target as HTMLElement | null;
      if (!tgt) return;
      if (tgt.closest('button, a, input, select, textarea')) return;

      // Ignore clicks directly on a native scrollbar track inside .table-wrap
      if (tgt.classList.contains('table-wrap')) {
        const rect = tgt.getBoundingClientRect();
        if (e.clientX >= rect.left + tgt.clientWidth || e.clientY >= rect.top + tgt.clientHeight) {
          return;
        }
      }

      // On 'centers', clicking a customer row navigates to that center; only non-row clicks expand
      if (id === 'centers' && allowCenterRowClick && tgt.closest('tbody tr')) {
        return;
      }

      onExpandBlock?.(id);
    };

    return (
      <div
        className="ccp-portal-grid"
        style={{
          gridTemplateRows: !selectedCenter
            ? 'auto minmax(240px, 1fr)'
            : 'auto minmax(220px, 1fr) auto',
        }}
      >
        {activeIds.map((id) => {
          const b = workspace.blocks[id];
          const pos = portalGridMap[id];
          const isKpiStrip = id === 'kpi';
          const expandable = isExpandablePortalBlock(id);
          const isBodyClickable = expandable && id !== 'centers';
          return (
            <div
              key={id}
              className={`ccp-widget-card ccp-portal-card ${isKpiStrip ? 'ccp-portal-kpi-strip' : ''} ${
                expandable ? 'is-expandable' : ''
              } ${isBodyClickable ? 'is-expandable-body' : ''}`}
              style={{
                position: 'relative',
                gridColumn: pos.col,
                gridRow: pos.row,
              }}
              onClick={expandable ? (e) => handlePortalCardClick(e, id) : undefined}
              title={isBodyClickable ? '클릭하여 팝업창에서 크게 보기' : undefined}
            >
              {!isKpiStrip && renderPortalHeader(id)}
              {renderBlockBody(b)}
            </div>
          );
        })}
      </div>
    );
  }

  // Free Magnetic-Snap Pixel Canvas for Widget Window
  if (activeIds.length === 0) {
    return (
      <div
        ref={setStageRef}
        className="ccp-canvas-stage card"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'var(--muted)',
        }}
      >
        {externalDropPreview ? (
          <div style={{ color: 'var(--primary)', fontWeight: 700 }}>여기에 놓아 지표를 배치하세요</div>
        ) : (
          <div>배치된 지표가 없습니다.</div>
        )}
      </div>
    );
  }

  const renderScaleX = inter ? inter.scaleX : lockedRenderLayout ? lockedRenderLayout.sx : scaleX;
  const renderScaleY = inter ? inter.scaleY : lockedRenderLayout ? lockedRenderLayout.sy : scaleY;

  return (
    <div ref={setStageRef} className="ccp-canvas-stage">
      {/* Live Magnetic Alignment Guides */}
      {inter?.guideX !== null && inter?.guideX !== undefined && (
        <div
          className="ccp-snap-guide-v"
          style={{ left: Math.round(inter.guideX * renderScaleX) }}
        />
      )}
      {inter?.guideY !== null && inter?.guideY !== undefined && (
        <div
          className="ccp-snap-guide-h"
          style={{ top: Math.round(inter.guideY * renderScaleY) }}
        />
      )}

      {/* Drop Preview when dragging from Bottom Tray */}
      {externalDropPreview && (
        <div
          className="ccp-drop-ghost"
          style={{
            left: Math.round(externalDropPreview.x * renderScaleX),
            top: Math.round(externalDropPreview.y * renderScaleY),
            width: Math.max(40, Math.round((externalDropPreview.x + externalDropPreview.w) * renderScaleX) - Math.round(externalDropPreview.x * renderScaleX)),
            height: Math.max(24, Math.round((externalDropPreview.y + externalDropPreview.h) * renderScaleY) - Math.round(externalDropPreview.y * renderScaleY)),
          }}
        >
          여기에 추가
        </div>
      )}

      {activeIds.map((id) => {
        const b = workspace.blocks[id];
        const isInteracting = inter?.id === id;
        const rect =
          inter?.curAll[id] ||
          (lockedRenderLayout ? lockedRenderLayout.layout.lockRects[id] : undefined) ||
          b;

        const left = Math.round(rect.x * renderScaleX);
        const top = Math.round(rect.y * renderScaleY);
        const right = Math.round((rect.x + rect.w) * renderScaleX);
        const bottom = Math.round((rect.y + rect.h) * renderScaleY);
        const width = Math.max(40, right - left);
        const height = Math.max(20, bottom - top);

        return (
          <div
            key={id}
            className={`ccp-widget-card ${isLocked ? 'is-locked' : 'is-editable'} ${isInteracting ? 'is-dragging' : ''}`}
            style={
              {
                position: 'absolute',
                left,
                top,
                width,
                height,
                '--ccp-font': `${fontFor(b)}px`,
              } as React.CSSProperties
            }
            onClick={
              !isLocked
                ? (e) => {
                    if (Date.now() < suppressClickUntilRef.current) return;
                    const tgt = e.target as HTMLElement | null;
                    if (tgt?.closest('.ccp-widget-remove-btn, [class^="ccp-rh-"]')) {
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

            {isInteracting && inter.kind !== 'move' && (
              <div
                className="chip mono"
                style={{
                  position: 'absolute',
                  bottom: 6,
                  right: 16,
                  zIndex: 35,
                  pointerEvents: 'none',
                  fontSize: 10.5,
                }}
              >
                {rect.w} × {rect.h}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
