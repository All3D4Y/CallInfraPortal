import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  GripHorizontal,
  PhoneCall,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
import {
  CcpBlockConfig,
  CcpBlockId,
  CcpCenterDetailDto,
  CcpCenterSummaryDto,
  CcpSummaryResponse,
  CcpWorkspaceConfig,
} from '../../types/portal';
import {
  CCP_GRID_COLS,
  CCP_MAX_H,
  CCP_MIN_H,
  CCP_MIN_W,
  clampNum,
  computeVisualLayout,
  getApplicableBlockIds,
  moveBlockInMap,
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
  forceCompact?: boolean;
  onSelectCenter: (customerName: string) => void;
  onUpdateWorkspace: (next: CcpWorkspaceConfig) => void;
  onOpenBlockSettings: (blockId: CcpBlockId) => void;
}

type DragMode = 'move' | 'resize-e' | 'resize-s' | 'resize-se';

interface DragState {
  mode: DragMode;
  id: CcpBlockId;
  startClientX: number;
  startClientY: number;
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
  forceCompact,
  onSelectCenter,
  onUpdateWorkspace,
  onOpenBlockSettings,
}) => {
  const gridRef = useRef<HTMLDivElement | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const dragRef = useRef<DragState | null>(null);
  dragRef.current = drag;

  const [centerSearch, setCenterSearch] = useState('');
  const [queueSearch, setQueueSearch] = useState('');
  const [agentSearch, setAgentSearch] = useState('');

  const hasCenter = Boolean(selectedCenter);
  const activeIds = useMemo(
    () => getApplicableBlockIds(workspace.blocks, hasCenter),
    [workspace.blocks, hasCenter]
  );

  const { rects, maxRow } = useMemo(
    () => computeVisualLayout(workspace.blocks, activeIds),
    [workspace.blocks, activeIds]
  );

  const compact = forceCompact || workspace.compactMode;
  const gapPx = compact ? 6 : 10;

  const dragCtxRef = useRef({ workspace, activeIds, gapPx, onUpdateWorkspace });
  dragCtxRef.current = { workspace, activeIds, gapPx, onUpdateWorkspace };

  const updateBlock = useCallback(
    (id: CcpBlockId, patch: Partial<CcpBlockConfig>) => {
      onUpdateWorkspace({
        ...workspace,
        blocks: {
          ...workspace.blocks,
          [id]: { ...workspace.blocks[id], ...patch },
        },
      });
    },
    [workspace, onUpdateWorkspace]
  );

  const currentCenterSummary = useMemo(() => {
    if (centerDetail?.summary) return centerDetail.summary;
    if (selectedCenter && summary) {
      return summary.centers.find((c) => c.customerName === selectedCenter) || null;
    }
    return null;
  }, [centerDetail, selectedCenter, summary]);

  const beginDrag = (e: React.PointerEvent, id: CcpBlockId, mode: DragMode) => {
    if (workspace.layoutLocked || e.button !== 0) return;
    if (mode === 'move') {
      const tgt = e.target as HTMLElement | null;
      if (tgt?.closest('button, input, select, option, a, label')) return;
    }
    const gridEl = gridRef.current;
    const vr = rects.get(id);
    if (!gridEl || !vr) return;

    e.preventDefault();
    e.stopPropagation();

    const gRect = gridEl.getBoundingClientRect();
    const colPx = Math.max(20, (gRect.width - gapPx * (CCP_GRID_COLS - 1)) / CCP_GRID_COLS);
    const rowPx = Math.max(
      28,
      (gRect.height - gapPx * Math.max(0, maxRow - 1)) / Math.max(1, maxRow)
    );

    setDrag({
      mode,
      id,
      startClientX: e.clientX,
      startClientY: e.clientY,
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
    const doc = gridRef.current?.ownerDocument || document;
    const win = doc.defaultView || window;

    const handleMove = (ev: PointerEvent) => {
      const cur = dragRef.current;
      if (!cur) return;
      const dxCells = Math.round((ev.clientX - cur.startClientX) / (cur.colPx + gapPx));
      const dyCells = Math.round((ev.clientY - cur.startClientY) / (cur.rowPx + gapPx));

      if (cur.mode === 'move') {
        const nextX = clampNum(cur.origX + dxCells, 0, CCP_GRID_COLS - cur.origW);
        const nextY = Math.max(0, cur.origY + dyCells);
        setDrag((p) => (p ? { ...p, targetX: nextX, targetY: nextY } : null));
      } else {
        const nextW =
          cur.mode === 'resize-s'
            ? cur.origW
            : clampNum(cur.origW + dxCells, CCP_MIN_W, CCP_GRID_COLS - cur.origX);
        const nextH =
          cur.mode === 'resize-e'
            ? cur.origH
            : clampNum(cur.origH + dyCells, CCP_MIN_H, CCP_MAX_H);
        setDrag((p) => (p ? { ...p, targetW: nextW, targetH: nextH } : null));
      }
    };

    const handleUp = () => {
      const cur = dragRef.current;
      const ctx = dragCtxRef.current;
      setDrag(null);
      if (!cur) return;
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

  // Filtered & sorted rows per block
  const filteredCenters = useMemo(() => {
    const cfg = workspace.blocks.centers;
    const list = [...(summary?.centers || [])];
    const q = centerSearch.trim().toLowerCase();
    const favSet = new Set(favoriteCustomers);

    const out = list.filter((c) => {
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
      if (q && !c.customerName.toLowerCase().includes(q) && !(c.primaryAgentGroup || '').toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });

    out.sort((a, b) => {
      if (cfg.sortBy === 'waitingDesc') return b.waitingCalls - a.waitingCalls || b.loggedInAgents - a.loggedInAgents;
      if (cfg.sortBy === 'loggedInDesc') return b.loggedInAgents - a.loggedInAgents || a.customerName.localeCompare(b.customerName, 'ko');
      if (cfg.sortBy === 'slaAsc') return a.slaPercent - b.slaPercent;
      return a.customerName.localeCompare(b.customerName, 'ko');
    });
    return out;
  }, [summary, workspace.blocks.centers, centerSearch, favoriteCustomers, nowSec, warnWaitCount, warnWaitSec, warnSla]);

  const filteredQueues = useMemo(() => {
    const cfg = workspace.blocks.queues;
    const list = [...(centerDetail?.queues || [])];
    const q = queueSearch.trim().toLowerCase();

    const out = list.filter((item) => {
      if (cfg.rowFilter === 'ACTIVE_ONLY' && item.waitingCalls <= 0 && item.enteredCalls <= 0) return false;
      if (cfg.rowFilter === 'RSI_ONLY' && !item.objectType.toLowerCase().includes('route')) return false;
      if (cfg.rowFilter === 'VQ_ONLY' && !item.objectType.toLowerCase().includes('virt')) return false;
      if (
        q &&
        !item.objectId.toLowerCase().includes(q) &&
        !(item.label || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });

    out.sort((a, b) => {
      if (cfg.sortBy === 'enteredDesc') return b.enteredCalls - a.enteredCalls || b.waitingCalls - a.waitingCalls;
      if (cfg.sortBy === 'nameAsc') return (a.label || a.objectId).localeCompare(b.label || b.objectId, 'ko');
      return b.waitingCalls - a.waitingCalls || b.enteredCalls - a.enteredCalls;
    });
    return out;
  }, [centerDetail, workspace.blocks.queues, queueSearch]);

  const filteredAgents = useMemo(() => {
    const cfg = workspace.blocks.agents;
    const list = [...(centerDetail?.agents || [])];
    const q = agentSearch.trim().toLowerCase();

    const out = list.filter((a) => {
      if (cfg.rowFilter === 'ACTIVE' && a.statusName === 'LoggedOut') return false;
      if (cfg.rowFilter === 'WAIT' && a.statusName !== 'WaitForNextCall') return false;
      if (cfg.rowFilter === 'CALL' && !a.statusName.startsWith('Call')) return false;
      if (cfg.rowFilter === 'ACW' && !a.statusName.startsWith('AfterCallWork')) return false;
      if (cfg.rowFilter === 'NR' && a.statusName !== 'NotReadyForNextCall') return false;
      if (q) {
        const hit =
          a.employeeId.toLowerCase().includes(q) ||
          a.name.toLowerCase().includes(q) ||
          a.loginId.toLowerCase().includes(q) ||
          a.placeId.toLowerCase().includes(q) ||
          a.dnId.toLowerCase().includes(q) ||
          a.reasonLabelKo.toLowerCase().includes(q) ||
          a.statusLabelKo.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });

    out.sort((a, b) => {
      if (cfg.sortBy === 'durationDesc') {
        const da = a.stateChangedAtEpoch > 0 ? Math.max(0, nowSec - a.stateChangedAtEpoch) : -1;
        const db = b.stateChangedAtEpoch > 0 ? Math.max(0, nowSec - b.stateChangedAtEpoch) : -1;
        return db - da;
      }
      if (cfg.sortBy === 'nameAsc') return (a.name || a.employeeId).localeCompare(b.name || b.employeeId, 'ko');
      if (cfg.sortBy === 'employeeIdAsc') return a.employeeId.localeCompare(b.employeeId, 'en', { numeric: true });
      return (
        agentStatusPriority(a.statusName) - agentStatusPriority(b.statusName) ||
        (a.name || a.employeeId).localeCompare(b.name || b.employeeId, 'ko')
      );
    });
    return out;
  }, [centerDetail, workspace.blocks.agents, agentSearch, nowSec]);

  const fontFor = (b: CcpBlockConfig) => b.fontSizePx || workspace.fontSizePx || 12;

  const renderTitleBar = (
    b: CcpBlockConfig,
    icon: React.ReactNode,
    title: string,
    extra?: React.ReactNode
  ) => (
    <div
      className={`ccp-widget-titlebar ${workspace.layoutLocked ? '' : 'draggable'}`}
      onPointerDown={(e) => beginDrag(e, b.id, 'move')}
      title={workspace.layoutLocked ? undefined : '드래그하여 위젯 위치 이동'}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
        {!workspace.layoutLocked && (
          <GripHorizontal size={13} style={{ color: 'var(--muted)', flexShrink: 0 }} />
        )}
        {icon}
        <span className="ccp-block-title">{title}</span>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
        {extra}
        <button
          type="button"
          className="btn xs"
          style={{ padding: '0 5px', height: 21 }}
          onClick={() => onOpenBlockSettings(b.id)}
          title={`${title} 열/필터/글꼴 설정`}
        >
          <SlidersHorizontal size={11} />
        </button>
      </div>
    </div>
  );

  const renderResizeHandles = (id: CcpBlockId) =>
    workspace.layoutLocked ? null : (
      <>
        <div
          className="ccp-resize-e"
          onPointerDown={(e) => beginDrag(e, id, 'resize-e')}
          title="가로 너비 조절"
        />
        <div
          className="ccp-resize-s"
          onPointerDown={(e) => beginDrag(e, id, 'resize-s')}
          title="세로 높이 조절"
        />
        <div
          className="ccp-resize-se"
          onPointerDown={(e) => beginDrag(e, id, 'resize-se')}
          title="가로·세로 크기 조절"
        />
      </>
    );

  const cs = currentCenterSummary;
  const gt = summary?.globalTotals;

  const renderBlockContent = (b: CcpBlockConfig): React.ReactNode => {
    const col = b.columns;
    const isChecked = (k: string, def = true) => (col[k] !== undefined ? Boolean(col[k]) : def);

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
      if (isChecked('waiting')) {
        cards.push(
          <div className="kpi-card" key="waiting">
            <span className="kpi-label">현재 대기호</span>
            <span className="kpi-value mono" style={{ color: waitCalls >= warnWaitCount ? 'var(--err-fg)' : 'var(--oxe)' }}>
              {waitCalls}
            </span>
          </div>
        );
      }
      if (isChecked('maxWait')) {
        cards.push(
          <div className="kpi-card" key="maxWait">
            <span className="kpi-label">최장 대기시간</span>
            <span className="kpi-value mono" style={{ color: waitCalls > 0 && maxWait >= warnWaitSec ? 'var(--err-fg)' : undefined }}>
              {formatCcpDuration(maxWait)}
            </span>
          </div>
        );
      }
      if (isChecked('agentsOnline')) {
        cards.push(
          <div className="kpi-card" key="agentsOnline">
            <span className="kpi-label">로그인 / 대기</span>
            <span className="kpi-value mono">{loggedIn} / {waitAg}</span>
          </div>
        );
      }
      if (isChecked('agentsBreakdown')) {
        cards.push(
          <div className="kpi-card" key="agentsBreakdown">
            <span className="kpi-label">통화 / 후처리 / 이석</span>
            <span className="kpi-value mono">{onCall} / {acw} / {nr}</span>
          </div>
        );
      }
      if (isChecked('callsToday')) {
        cards.push(
          <div className="kpi-card" key="callsToday">
            <span className="kpi-label">인입 / 응답 / 포기</span>
            <span className="kpi-value mono">{entered} / {answered} / {abandoned}</span>
          </div>
        );
      }
      if (isChecked('sla')) {
        cards.push(
          <div className="kpi-card" key="sla">
            <span className="kpi-label">서비스 레벨 (SLA)</span>
            <span className="kpi-value mono" style={{ color: entered > 0 && slaVal < warnSla ? 'var(--err-fg)' : 'var(--primary)' }}>
              {slaVal}%
            </span>
          </div>
        );
      }

      return (
        <>
          {renderTitleBar(
            b,
            <Activity size={13} style={{ color: 'var(--oxe)' }} />,
            selectedCenter ? `${selectedCenter} 핵심 KPI` : '전사 핵심 KPI 요약'
          )}
          <div className="ccp-widget-body">
            {cards.length === 0 ? (
              <div style={{ color: 'var(--muted)', padding: 10 }}>표시할 KPI 항목을 설정에서 선택하세요.</div>
            ) : (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))',
                  gap: compact ? 5 : 8,
                  flex: 1,
                }}
              >
                {cards}
              </div>
            )}
          </div>
        </>
      );
    }

    if (b.id === 'centers') {
      const showCols = {
        customerName: isChecked('customerName', true),
        primaryAgentGroup: isChecked('primaryAgentGroup', true),
        loggedInAgents: isChecked('loggedInAgents', true),
        waitAgents: isChecked('waitAgents', true),
        onCallAgents: isChecked('onCallAgents', true),
        acwAgents: isChecked('acwAgents', true),
        notReadyAgents: isChecked('notReadyAgents', true),
        reasonDetail: isChecked('reasonDetail', true),
        waitingCalls: isChecked('waitingCalls', true),
        maxWait: isChecked('maxWait', true),
        enteredCalls: isChecked('enteredCalls', true),
        answeredCalls: isChecked('answeredCalls', true),
        abandonedCalls: isChecked('abandonedCalls', true),
        answerRate: isChecked('answerRate', true),
        sla: isChecked('sla', true),
      };
      const colCount = Math.max(1, Object.values(showCols).filter(Boolean).length);

      return (
        <>
          {renderTitleBar(
            b,
            <Activity size={13} style={{ color: 'var(--oxe)' }} />,
            '전 고객사 실시간 현황',
            <>
              <select
                className="select sm"
                style={{ width: 122 }}
                value={b.rowFilter}
                onChange={(e) => updateBlock('centers', { rowFilter: e.target.value })}
              >
                <option value="ALL">전체 ({summary?.centers.length || 0})</option>
                <option value="LOGGED_IN">로그인 있음</option>
                <option value="TRAFFIC">트래픽 활성</option>
                <option value="ALERT">경보 발생만</option>
                <option value="FAVORITES">관심 센터만</option>
              </select>
              <select
                className="select sm"
                style={{ width: 100 }}
                value={b.sortBy}
                onChange={(e) => updateBlock('centers', { sortBy: e.target.value })}
              >
                <option value="nameAsc">이름순</option>
                <option value="waitingDesc">대기호순</option>
                <option value="loggedInDesc">로그인순</option>
                <option value="slaAsc">SLA 낮은순</option>
              </select>
              <input
                className="input sm"
                style={{ width: 108 }}
                value={centerSearch}
                onChange={(e) => setCenterSearch(e.target.value)}
                placeholder="센터 검색..."
              />
            </>
          )}
          <div className="ccp-widget-body">
            <div className="table-wrap">
              <table className="data-table centered">
                <thead>
                  <tr>
                    {showCols.customerName && <th>센터명</th>}
                    {showCols.primaryAgentGroup && <th>대표 그룹</th>}
                    {showCols.loggedInAgents && <th>로그인</th>}
                    {showCols.waitAgents && <th>대기</th>}
                    {showCols.onCallAgents && <th>통화</th>}
                    {showCols.acwAgents && <th>후처리</th>}
                    {showCols.notReadyAgents && <th>총이석</th>}
                    {showCols.reasonDetail && <th>휴/식/교/회/프</th>}
                    {showCols.waitingCalls && <th>대기호</th>}
                    {showCols.maxWait && <th>최장대기</th>}
                    {showCols.enteredCalls && <th>인입</th>}
                    {showCols.answeredCalls && <th>응답</th>}
                    {showCols.abandonedCalls && <th>포기</th>}
                    {showCols.answerRate && <th>응답률</th>}
                    {showCols.sla && <th>SLA</th>}
                  </tr>
                </thead>
                <tbody>
                  {filteredCenters.length === 0 ? (
                    <tr>
                      <td colSpan={colCount} style={{ color: 'var(--muted)', padding: 16 }}>
                        조건에 해당하는 센터가 없습니다.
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
                          style={{ cursor: 'pointer' }}
                          onClick={() => onSelectCenter(c.customerName)}
                        >
                          {showCols.customerName && (
                            <td style={{ fontWeight: 700, textAlign: 'left', whiteSpace: 'nowrap' }}>
                              {(alertW || alertT || alertS) && (
                                <AlertTriangle
                                  size={12}
                                  style={{ color: 'var(--err-fg)', marginRight: 4, verticalAlign: 'middle' }}
                                />
                              )}
                              {c.customerName}
                            </td>
                          )}
                          {showCols.primaryAgentGroup && <td className="mono">{c.primaryAgentGroup || '-'}</td>}
                          {showCols.loggedInAgents && <td className="mono" style={{ fontWeight: 700 }}>{c.loggedInAgents}</td>}
                          {showCols.waitAgents && <td className="mono" style={{ color: 'var(--primary)', fontWeight: 700 }}>{c.waitAgents}</td>}
                          {showCols.onCallAgents && <td className="mono">{c.onCallAgents}</td>}
                          {showCols.acwAgents && <td className="mono">{c.acwAgents}</td>}
                          {showCols.notReadyAgents && <td className="mono">{c.notReadyAgents}</td>}
                          {showCols.reasonDetail && <td className="mono" style={{ color: 'var(--muted)' }}>{reasonStr}</td>}
                          {showCols.waitingCalls && (
                            <td className="mono" style={{ fontWeight: 800, color: alertW ? 'var(--err-fg)' : undefined }}>
                              {c.waitingCalls}
                            </td>
                          )}
                          {showCols.maxWait && (
                            <td className="mono" style={{ color: alertT ? 'var(--err-fg)' : undefined }}>
                              {formatCcpDuration(liveMax)}
                            </td>
                          )}
                          {showCols.enteredCalls && <td className="mono">{c.enteredCalls}</td>}
                          {showCols.answeredCalls && <td className="mono">{c.answeredCalls}</td>}
                          {showCols.abandonedCalls && <td className="mono">{c.abandonedCalls}</td>}
                          {showCols.answerRate && <td className="mono">{c.answerRatePercent}%</td>}
                          {showCols.sla && (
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
        </>
      );
    }

    if (b.id === 'queues') {
      const showCols = {
        objectType: isChecked('objectType', true),
        objectId: isChecked('objectId', false),
        label: isChecked('label', true),
        waitingCalls: isChecked('waitingCalls', true),
        maxWait: isChecked('maxWait', true),
        enteredCalls: isChecked('enteredCalls', true),
        answeredCalls: isChecked('answeredCalls', true),
        abandonedCalls: isChecked('abandonedCalls', true),
        answerRate: isChecked('answerRate', false),
        sla: isChecked('sla', true),
      };
      const colCount = Math.max(1, Object.values(showCols).filter(Boolean).length);

      return (
        <>
          {renderTitleBar(
            b,
            <PhoneCall size={13} style={{ color: 'var(--primary)' }} />,
            `큐 / RSI / VQueue (${filteredQueues.length})`,
            <>
              <select
                className="select sm"
                style={{ width: 92 }}
                value={b.rowFilter}
                onChange={(e) => updateBlock('queues', { rowFilter: e.target.value })}
              >
                <option value="ALL">전체</option>
                <option value="ACTIVE_ONLY">활성만</option>
                <option value="RSI_ONLY">RSI만</option>
                <option value="VQ_ONLY">VQ만</option>
              </select>
              <select
                className="select sm"
                style={{ width: 88 }}
                value={b.sortBy}
                onChange={(e) => updateBlock('queues', { sortBy: e.target.value })}
              >
                <option value="waitingDesc">대기호순</option>
                <option value="enteredDesc">인입순</option>
                <option value="nameAsc">이름순</option>
              </select>
              <input
                className="input sm"
                style={{ width: 86 }}
                value={queueSearch}
                onChange={(e) => setQueueSearch(e.target.value)}
                placeholder="큐 검색..."
              />
            </>
          )}
          <div className="ccp-widget-body">
            <div className="table-wrap">
              <table className="data-table centered">
                <thead>
                  <tr>
                    {showCols.objectType && <th>구분</th>}
                    {showCols.objectId && <th>ID</th>}
                    {showCols.label && <th>오브젝트 (설명)</th>}
                    {showCols.waitingCalls && <th>대기호</th>}
                    {showCols.maxWait && <th>최장대기</th>}
                    {showCols.enteredCalls && <th>인입</th>}
                    {showCols.answeredCalls && <th>응답</th>}
                    {showCols.abandonedCalls && <th>포기</th>}
                    {showCols.answerRate && <th>응답률</th>}
                    {showCols.sla && <th>SLA</th>}
                  </tr>
                </thead>
                <tbody>
                  {filteredQueues.length === 0 ? (
                    <tr>
                      <td colSpan={colCount} style={{ color: 'var(--muted)', padding: 14 }}>
                        표시할 RoutePoint / VQueue 없음
                      </td>
                    </tr>
                  ) : (
                    filteredQueues.map((q) => (
                      <tr key={`${q.objectType}:${q.objectId}`}>
                        {showCols.objectType && <td><span className="chip">{q.objectType}</span></td>}
                        {showCols.objectId && <td className="mono">{q.objectId}</td>}
                        {showCols.label && (
                          <td className="mono" style={{ textAlign: 'left', whiteSpace: 'nowrap' }}>
                            {q.label || q.objectId}
                          </td>
                        )}
                        {showCols.waitingCalls && (
                          <td className="mono" style={{ fontWeight: 700, color: q.waitingCalls >= warnWaitCount ? 'var(--err-fg)' : undefined }}>
                            {q.waitingCalls}
                          </td>
                        )}
                        {showCols.maxWait && <td className="mono">{formatCcpDuration(q.maxWaitTimeSec)}</td>}
                        {showCols.enteredCalls && <td className="mono">{q.enteredCalls}</td>}
                        {showCols.answeredCalls && <td className="mono">{q.answeredCalls}</td>}
                        {showCols.abandonedCalls && <td className="mono">{q.abandonedCalls}</td>}
                        {showCols.answerRate && <td className="mono">{q.answerRatePercent}%</td>}
                        {showCols.sla && <td className="mono">{q.serviceFactorPercent}%</td>}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      );
    }

    if (b.id === 'agents') {
      const showCols = {
        statusBar: isChecked('statusBar', true),
        employeeId: isChecked('employeeId', true),
        name: isChecked('name', true),
        loginId: isChecked('loginId', false),
        placeDn: isChecked('placeDn', false),
        groups: isChecked('groups', false),
        status: isChecked('status', true),
        duration: isChecked('duration', true),
      };
      const tableCols = [
        showCols.employeeId,
        showCols.name,
        showCols.loginId,
        showCols.placeDn,
        showCols.groups,
        showCols.status,
        showCols.duration,
      ];
      const activeColCount = tableCols.filter(Boolean).length;
      const fallbackShowName = activeColCount === 0;

      return (
        <>
          {renderTitleBar(
            b,
            <Users size={13} style={{ color: 'var(--oxe)' }} />,
            `상담원 실시간 상태 (${filteredAgents.length})`,
            <>
              <span className={`pill ${centerDetail?.tier2Active ? 'ok' : 'warn'}`}>
                {centerDetail?.tier2Active ? 'Tier2' : '연결중'}
              </span>
              <select
                className="select sm"
                style={{ width: 88 }}
                value={b.rowFilter}
                onChange={(e) => updateBlock('agents', { rowFilter: e.target.value })}
                title="상담원 행 필터"
              >
                <option value="ACTIVE">로그인만</option>
                <option value="ALL">전체 ({centerDetail?.agents.length || 0})</option>
                <option value="WAIT">대기만</option>
                <option value="CALL">통화만</option>
                <option value="ACW">후처리만</option>
                <option value="NR">이석만</option>
              </select>
              <select
                className="select sm"
                style={{ width: 92 }}
                value={b.sortBy}
                onChange={(e) => updateBlock('agents', { sortBy: e.target.value })}
                title="정렬 기준"
              >
                <option value="statusPriority">상태순</option>
                <option value="durationDesc">지속시간순</option>
                <option value="nameAsc">이름순</option>
                <option value="employeeIdAsc">사번순</option>
              </select>
              <input
                className="input sm"
                style={{ width: 92 }}
                value={agentSearch}
                onChange={(e) => setAgentSearch(e.target.value)}
                placeholder="사번/이름..."
              />
            </>
          )}
          <div className="ccp-widget-body">
            {showCols.statusBar && cs && (
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', flexShrink: 0 }}>
                <button
                  type="button"
                  className={`pill ${b.rowFilter === 'ACTIVE' ? 'ok' : ''}`}
                  style={{ cursor: 'pointer' }}
                  onClick={() => updateBlock('agents', { rowFilter: 'ACTIVE' })}
                >
                  로그인 {cs.loggedInAgents}
                </button>
                <button
                  type="button"
                  className={`pill ok`}
                  style={{ cursor: 'pointer', outline: b.rowFilter === 'WAIT' ? '2px solid var(--primary)' : undefined }}
                  onClick={() => updateBlock('agents', { rowFilter: b.rowFilter === 'WAIT' ? 'ACTIVE' : 'WAIT' })}
                >
                  대기 {cs.waitAgents}
                </button>
                <button
                  type="button"
                  className="pill warn"
                  style={{ cursor: 'pointer', outline: b.rowFilter === 'CALL' ? '2px solid var(--primary)' : undefined }}
                  onClick={() => updateBlock('agents', { rowFilter: b.rowFilter === 'CALL' ? 'ACTIVE' : 'CALL' })}
                >
                  통화 {cs.onCallAgents}
                </button>
                <button
                  type="button"
                  className="pill"
                  style={{ cursor: 'pointer', outline: b.rowFilter === 'ACW' ? '2px solid var(--primary)' : undefined }}
                  onClick={() => updateBlock('agents', { rowFilter: b.rowFilter === 'ACW' ? 'ACTIVE' : 'ACW' })}
                >
                  후처리 {cs.acwAgents}
                </button>
                <button
                  type="button"
                  className="pill err"
                  style={{ cursor: 'pointer', outline: b.rowFilter === 'NR' ? '2px solid var(--primary)' : undefined }}
                  onClick={() => updateBlock('agents', { rowFilter: b.rowFilter === 'NR' ? 'ACTIVE' : 'NR' })}
                >
                  이석 {cs.notReadyAgents}
                </button>
                {Object.entries(cs.reasonCounts || {}).map(([rk, rv]) => (
                  <span key={rk} className="chip">{rk}: {rv}</span>
                ))}
              </div>
            )}

            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    {showCols.employeeId && <th>사번</th>}
                    {(showCols.name || fallbackShowName) && <th>이름</th>}
                    {showCols.loginId && <th>Login</th>}
                    {showCols.placeDn && <th>Place/DN</th>}
                    {showCols.groups && <th>소속 그룹</th>}
                    {(showCols.status || fallbackShowName) && <th>상태 / 이석사유</th>}
                    {showCols.duration && <th>지속시간</th>}
                  </tr>
                </thead>
                <tbody>
                  {filteredAgents.length === 0 ? (
                    <tr>
                      <td
                        colSpan={Math.max(2, activeColCount)}
                        style={{ textAlign: 'center', color: 'var(--muted)', padding: 14 }}
                      >
                        표시할 상담원 없음 ({b.rowFilter === 'ACTIVE' ? '현재 로그인 인원 없음' : '필터 결과 없음'})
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
                          {showCols.employeeId && <td className="mono">{a.employeeId}</td>}
                          {(showCols.name || fallbackShowName) && (
                            <td style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{a.name}</td>
                          )}
                          {showCols.loginId && <td className="mono">{a.loginId || '-'}</td>}
                          {showCols.placeDn && <td className="mono">{a.placeId || a.dnId || '-'}</td>}
                          {showCols.groups && (
                            <td style={{ color: 'var(--muted)', whiteSpace: 'nowrap' }}>
                              {(a.agentGroups || []).join(', ') || '-'}
                            </td>
                          )}
                          {(showCols.status || fallbackShowName) && (
                            <td>
                              <span className={`pill ${pillCls}`}>
                                {a.statusLabelKo}
                                {a.reasonLabelKo ? ` (${a.reasonLabelKo})` : ''}
                              </span>
                            </td>
                          )}
                          {showCols.duration && (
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
          </div>
        </>
      );
    }

    if (b.id === 'calls') {
      const kpiCards: React.ReactNode[] = [];
      if (cs) {
        if (isChecked('entered')) {
          kpiCards.push(
            <div className="kpi-card" key="entered">
              <span className="kpi-label">금일 인입 (Entered)</span>
              <span className="kpi-value mono">{cs.enteredCalls}</span>
            </div>
          );
        }
        if (isChecked('answered')) {
          kpiCards.push(
            <div className="kpi-card" key="answered">
              <span className="kpi-label">응답 (Answered)</span>
              <span className="kpi-value mono">{cs.answeredCalls} ({cs.answerRatePercent}%)</span>
            </div>
          );
        }
        if (isChecked('abandoned')) {
          kpiCards.push(
            <div className="kpi-card" key="abandoned">
              <span className="kpi-label">포기 (Abandoned)</span>
              <span className="kpi-value mono">{cs.abandonedCalls} ({cs.abandonRatePercent}%)</span>
            </div>
          );
        }
        if (isChecked('aht')) {
          kpiCards.push(
            <div className="kpi-card" key="aht">
              <span className="kpi-label">평균처리시간(AHT)</span>
              <span className="kpi-value mono">{formatCcpDuration(cs.ahtSeconds)}</span>
            </div>
          );
        }
      }

      return (
        <>
          {renderTitleBar(
            b,
            <Activity size={13} />,
            '금일 인입 · 응대율 · 포기콜 · 처리시간',
            cs ? <span className="chip">{cs.primaryAgentGroup || cs.customerName}</span> : undefined
          )}
          <div className="ccp-widget-body">
            {!cs ? (
              <div style={{ color: 'var(--muted)', padding: 10 }}>센터를 선택하면 콜 통계를 표시합니다.</div>
            ) : (
              <>
                {kpiCards.length > 0 && (
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))',
                      gap: compact ? 5 : 8,
                    }}
                  >
                    {kpiCards}
                  </div>
                )}
                {isChecked('detailFooter') && (
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', color: 'var(--muted)', fontSize: '0.92em' }}>
                    <span>IB 수: <strong className="mono">{cs.inboundCalls}</strong></span>
                    <span>· OB 수: <strong className="mono">{cs.outboundCalls}</strong></span>
                    <span>· 통화시간: <strong className="mono">{formatCcpDuration(cs.inboundTalkTimeSec)}</strong></span>
                    <span>· 후처리: <strong className="mono">{formatCcpDuration(cs.workTimeSec)}</strong></span>
                    <span>· 총로그인: <strong className="mono">{formatCcpDuration(cs.loginTimeSec)}</strong></span>
                  </div>
                )}
              </>
            )}
          </div>
        </>
      );
    }

    // sla block
    return (
      <>
        {renderTitleBar(
          b,
          <AlertTriangle size={13} style={{ color: 'var(--warn-fg)' }} />,
          '서비스 레벨(SLA) & 임계치 경보',
          <span className="chip">목표 {warnSla}%</span>
        )}
        <div className="ccp-widget-body">
          {!cs ? (
            <div style={{ color: 'var(--muted)', padding: 10 }}>센터를 선택하면 SLA/경보를 표시합니다.</div>
          ) : (
            <>
              {isChecked('slaGauge') && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <div
                    className="mono"
                    style={{
                      fontSize: '2.1em',
                      fontWeight: 800,
                      color: cs.enteredCalls > 0 && cs.slaPercent < warnSla ? 'var(--err-fg)' : 'var(--oxe)',
                    }}
                  >
                    {cs.slaPercent}%
                  </div>
                  <div
                    style={{
                      flex: 1,
                      height: 11,
                      borderRadius: 99,
                      background: 'var(--surface-alt)',
                      overflow: 'hidden',
                      border: '1px solid var(--border)',
                    }}
                  >
                    <div
                      style={{
                        width: `${Math.min(100, Math.max(0, cs.slaPercent))}%`,
                        height: '100%',
                        background: cs.enteredCalls > 0 && cs.slaPercent < warnSla ? 'var(--err-fg)' : 'var(--oxe)',
                        transition: 'width 0.3s ease',
                      }}
                    />
                  </div>
                </div>
              )}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                {isChecked('alertWaiting') && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span>대기호 임계치 ({warnWaitCount}콜 이상)</span>
                    <span className={`pill ${cs.waitingCalls >= warnWaitCount ? 'err' : 'ok'}`}>
                      {cs.waitingCalls >= warnWaitCount ? `경고 (${cs.waitingCalls}콜)` : `정상 (${cs.waitingCalls}콜)`}
                    </span>
                  </div>
                )}
                {isChecked('alertWaitTime') && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span>최장 대기시간 ({warnWaitSec}초 이상)</span>
                    <span className={`pill ${getLiveMaxWaitSec(cs, nowSec) >= warnWaitSec && cs.waitingCalls > 0 ? 'err' : 'ok'}`}>
                      {getLiveMaxWaitSec(cs, nowSec) >= warnWaitSec && cs.waitingCalls > 0
                        ? `경고 (${getLiveMaxWaitSec(cs, nowSec)}초)`
                        : `정상 (${getLiveMaxWaitSec(cs, nowSec)}초)`}
                    </span>
                  </div>
                )}
                {isChecked('alertSla') && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span>목표 SLA ({warnSla}% 미만)</span>
                    <span className={`pill ${cs.enteredCalls > 0 && cs.slaPercent < warnSla ? 'err' : 'ok'}`}>
                      {cs.enteredCalls > 0 && cs.slaPercent < warnSla ? `미달 (${cs.slaPercent}%)` : `정상 (${cs.slaPercent}%)`}
                    </span>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </>
    );
  };

  if (activeIds.length === 0) {
    return (
      <div
        className="card"
        style={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 10,
          color: 'var(--muted)',
        }}
      >
        <div>표시 중인 위젯 블록이 없습니다.</div>
        <button className="btn sm primary" onClick={() => onOpenBlockSettings('agents')}>
          <SlidersHorizontal size={12} /> 위젯 커스텀 설정 열기
        </button>
      </div>
    );
  }

  return (
    <div
      ref={gridRef}
      className="ccp-widget-grid"
      style={{
        gap: gapPx,
        gridTemplateRows: workspace.fillWindow ? `repeat(${maxRow}, minmax(28px, 1fr))` : undefined,
        gridAutoRows: workspace.fillWindow ? undefined : '44px',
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
            ? `이동 → ${drag.targetX + 1}열, ${drag.targetY + 1}행`
            : `크기 ${drag.targetW}열 × ${drag.targetH}행`}
        </div>
      )}

      {activeIds.map((id) => {
        const b = workspace.blocks[id];
        const vr = rects.get(id) || { x: b.x, y: b.y, w: b.w, h: b.h };
        const isDragging = drag?.id === id;
        return (
          <div
            key={id}
            className={`ccp-widget-card ${compact ? 'compact' : ''} ${isDragging ? 'is-dragging' : ''}`}
            style={
              {
                gridColumn: `${vr.x + 1} / span ${vr.w}`,
                gridRow: `${vr.y + 1} / span ${vr.h}`,
                '--ccp-font': `${fontFor(b)}px`,
              } as React.CSSProperties
            }
          >
            {renderBlockContent(b)}
            {renderResizeHandles(id)}
          </div>
        );
      })}
    </div>
  );
};
