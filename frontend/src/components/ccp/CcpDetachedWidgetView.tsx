import React, { useEffect, useRef, useState } from 'react';
import { Lock, Maximize2, Minus, Plus, Unlock } from 'lucide-react';
import {
  CcpBlockId,
  CcpCenterDetailDto,
  CcpSummaryResponse,
  CcpWorkspaceConfig,
} from '../../types/portal';
import {
  CCP_BLOCK_META,
  CCP_BLOCK_ORDER,
  CCP_CANVAS_DEFAULT_H,
  CCP_CANVAS_DEFAULT_W,
  CCP_DETACHED_DEFAULT_OUTER_CHROME_H,
  CCP_MIN_H,
  CCP_MIN_W,
  addBlockToWorkspace,
  clampNum,
  computeDetachedLockLayout,
  computeWhitespacePreservingScale,
  estimateLockToEditCardsDeltaH,
  fitBlocksToCanvas,
  getVisibleBlockIds,
  snapMoveRect,
} from '../../utils/ccpGridLayout';
import { UserPreferences } from '../../utils/userPrefs';
import { CcpWidgetCanvas } from './CcpWidgetCanvas';
import { CcpBlockDetailModal } from '../modals/CcpBlockDetailModal';

interface Props {
  isPip?: boolean;
  prefs: UserPreferences;
  summary: CcpSummaryResponse | null;
  centerDetail: CcpCenterDetailDto | null;
  selectedCenter: string;
  streamConnected: boolean;
  nowSec: number;
  warnWaitCount: number;
  warnWaitSec: number;
  warnSla: number;
  onSelectCenter: (cname: string) => void;
  onSavePrefs: (next: UserPreferences) => void;
}

interface TrayDragState {
  id: CcpBlockId;
  startX: number;
  startY: number;
  curX: number;
  curY: number;
  moved: boolean;
  preview: { x: number; y: number; w: number; h: number } | null;
}

export const CcpDetachedWidgetView: React.FC<Props> = ({
  prefs,
  summary,
  centerDetail,
  selectedCenter,
  streamConnected,
  nowSec,
  warnWaitCount,
  warnWaitSec,
  warnSla,
  onSelectCenter,
  onSavePrefs,
}) => {
  const shellRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const topBarRef = useRef<HTMLDivElement | null>(null);
  const trayRef = useRef<HTMLDivElement | null>(null);
  const lastOuterDeltaHRef = useRef<number>(CCP_DETACHED_DEFAULT_OUTER_CHROME_H);
  const stageSizeRef = useRef<{ w: number; h: number }>({
    w: CCP_CANVAS_DEFAULT_W,
    h: CCP_CANVAS_DEFAULT_H,
  });

  const [hovered, setHovered] = useState(false);
  const [detailBlockId, setDetailBlockId] = useState<CcpBlockId | null>(null);
  const [trayDrag, setTrayDrag] = useState<TrayDragState | null>(null);
  const trayDragRef = useRef<TrayDragState | null>(null);
  trayDragRef.current = trayDrag;

  const ws = prefs.ccpWorkspace;
  const isLocked = ws.layoutLocked;

  const handleUpdateWorkspace = (nextWs: CcpWorkspaceConfig) => {
    onSavePrefs({
      ...prefs,
      ccpWidgets: {
        queues: nextWs.blocks.queues.visible,
        agents: nextWs.blocks.agents.visible,
        calls: nextWs.blocks.calls.visible,
        sla: nextWs.blocks.sla.visible,
      },
      ccpWorkspace: nextWs,
    });
  };

  useEffect(() => {
    const doc = shellRef.current?.ownerDocument;
    if (!doc) return;
    const clearHover = () => setHovered(false);
    doc.addEventListener('mouseleave', clearHover);
    return () => doc.removeEventListener('mouseleave', clearHover);
  }, []);

  const trayDragCtxRef = useRef({ ws, handleUpdateWorkspace });
  trayDragCtxRef.current = { ws, handleUpdateWorkspace };

  const computeDropSlot = (id: CcpBlockId, clientX: number, clientY: number) => {
    const gEl = stageRef.current;
    if (!gEl) return null;
    const rect = gEl.getBoundingClientRect();
    if (
      clientX < rect.left ||
      clientX > rect.right ||
      clientY < rect.top ||
      clientY > rect.bottom
    ) {
      return null;
    }

    const curWs = trayDragCtxRef.current.ws;
    const visIds = getVisibleBlockIds(curWs.blocks);
    const { scaleX, scaleY, usedW, usedH } = computeWhitespacePreservingScale(
      curWs.blocks,
      visIds,
      rect.width,
      rect.height
    );
    const spaceW = usedW > 0 ? usedW : rect.width;
    const spaceH = usedH > 0 ? usedH : rect.height;

    const cfg = curWs.blocks[id];
    const w = Math.max(CCP_MIN_W, Math.min(spaceW, id === 'kpi' ? spaceW : cfg.w || 280));
    const h = Math.max(CCP_MIN_H, Math.min(spaceH, id === 'kpi' ? 62 : cfg.h || 180));
    const rawX = (clientX - rect.left) / (scaleX || 1) - w / 2;
    const rawY = (clientY - rect.top) / (scaleY || 1) - 16;

    const others = visIds.map((k) => curWs.blocks[k]);
    const snap = snapMoveRect(rawX, rawY, w, h, others, spaceW, spaceH);
    return { x: snap.x, y: snap.y, w: snap.w, h: snap.h };
  };

  useEffect(() => {
    if (!trayDrag) return;
    const doc = shellRef.current?.ownerDocument || document;
    const win = doc.defaultView || window;

    const onMove = (ev: PointerEvent) => {
      const cur = trayDragRef.current;
      if (!cur) return;
      const moved = cur.moved || Math.hypot(ev.clientX - cur.startX, ev.clientY - cur.startY) >= 6;
      const preview = moved ? computeDropSlot(cur.id, ev.clientX, ev.clientY) : null;
      setTrayDrag((p) => (p ? { ...p, curX: ev.clientX, curY: ev.clientY, moved, preview } : null));
    };

    const onUp = (ev: PointerEvent) => {
      const cur = trayDragRef.current;
      const ctx = trayDragCtxRef.current;
      const sz = stageSizeRef.current;
      const curVis = getVisibleBlockIds(ctx.ws.blocks);
      const spaceW = curVis.length > 0 ? Math.max(...curVis.map((k) => ctx.ws.blocks[k].x + ctx.ws.blocks[k].w)) : sz.w;
      const spaceH = curVis.length > 0 ? Math.max(...curVis.map((k) => ctx.ws.blocks[k].y + ctx.ws.blocks[k].h)) : sz.h;
      setTrayDrag(null);
      if (!cur) return;
      if (!cur.moved) {
        ctx.handleUpdateWorkspace({
          ...ctx.ws,
          blocks: addBlockToWorkspace(ctx.ws.blocks, cur.id, undefined, undefined, spaceW, spaceH),
        });
        return;
      }
      const slot = computeDropSlot(cur.id, ev.clientX, ev.clientY);
      if (slot) {
        ctx.handleUpdateWorkspace({
          ...ctx.ws,
          blocks: addBlockToWorkspace(ctx.ws.blocks, cur.id, slot.x, slot.y, spaceW, spaceH),
        });
      }
    };

    win.addEventListener('pointermove', onMove);
    win.addEventListener('pointerup', onUp);
    win.addEventListener('pointercancel', onUp);
    return () => {
      win.removeEventListener('pointermove', onMove);
      win.removeEventListener('pointerup', onUp);
      win.removeEventListener('pointercancel', onUp);
    };
  }, [Boolean(trayDrag)]);

  const visibleIds = getVisibleBlockIds(ws.blocks);
  const unplacedIds = CCP_BLOCK_ORDER.filter((id) => !visibleIds.includes(id));

  const handleToggleLock = (nextLocked: boolean) => {
    const doc = shellRef.current?.ownerDocument;
    const win = doc?.defaultView;
    const curStage = stageSizeRef.current;

    if (nextLocked) {
      const topH = topBarRef.current?.getBoundingClientRect().height || 0;
      const trayH = trayRef.current?.getBoundingClientRect().height || 0;
      const outerDeltaH = Math.round(topH + trayH);
      if (outerDeltaH > 0) {
        lastOuterDeltaHRef.current = outerDeltaH;
      }
      const lockLayout = computeDetachedLockLayout(
        ws.blocks,
        visibleIds,
        curStage.w,
        curStage.h
      );
      const totalDeltaH = outerDeltaH + lockLayout.cardsDeltaH;
      if (win && typeof win.resizeBy === 'function' && totalDeltaH > 0) {
        try {
          win.resizeBy(0, -totalDeltaH);
        } catch {}
      }
    } else {
      const outerDeltaH = lastOuterDeltaHRef.current || CCP_DETACHED_DEFAULT_OUTER_CHROME_H;
      const cardsDeltaH = estimateLockToEditCardsDeltaH(
        ws.blocks,
        visibleIds,
        curStage.w,
        curStage.h
      );
      const totalDeltaH = outerDeltaH + cardsDeltaH;
      if (win && typeof win.resizeBy === 'function' && totalDeltaH > 0) {
        try {
          win.resizeBy(0, totalDeltaH);
        } catch {}
      }
    }

    handleUpdateWorkspace({ ...ws, layoutLocked: nextLocked });
  };

  return (
    <div
      ref={shellRef}
      className={`ccp-detached-shell ${isLocked ? 'is-locked' : ''} ${hovered ? 'hovered' : ''}`}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      {/* LOCKED VIEW MODE: Top bar hidden; hover-only unlock trigger */}
      {isLocked && (
        <div className="ccp-floating-lock">
          <button
            type="button"
            className="btn xs"
            style={{ opacity: 0.94, boxShadow: '0 2px 8px rgba(0,0,0,0.28)', padding: '2px 7px', fontSize: 10.5 }}
            onClick={() => handleToggleLock(false)}
            title="수정 모드로 전환"
          >
            <Unlock size={10} /> 수정
          </button>
        </div>
      )}

      {/* UNLOCKED EDIT MODE: Ultra-slim single-row top bar */}
      {!isLocked && (
        <div ref={topBarRef} className="ccp-detached-topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0, flex: '1 1 auto' }}>
            <span
              style={{
                width: 6,
                height: 6,
                borderRadius: '50%',
                background: summary?.statServerConnected && streamConnected ? 'var(--oxe)' : 'var(--warn-fg)',
                flexShrink: 0,
              }}
              title={summary?.statServerConnected && streamConnected ? '실시간 연결됨' : '연결중'}
            />
            <select
              className="select sm"
              style={{ flex: '1 1 80px', minWidth: 64, maxWidth: 168, height: 21, fontSize: 11, padding: '0 5px' }}
              value={selectedCenter}
              onChange={(e) => onSelectCenter(e.target.value)}
              disabled={Boolean(summary?.restrictedToAssigned && (summary?.centers.length || 0) <= 1)}
            >
              {!summary?.restrictedToAssigned && (
                <option value="">전체 센터 ({summary?.centers.length || 0})</option>
              )}
              {summary?.restrictedToAssigned && (summary?.centers.length || 0) === 0 && (
                <option value="">배정된 센터 없음</option>
              )}
              {(summary?.centers || []).map((c) => (
                <option key={c.customerName} value={c.customerName}>
                  {c.customerName}
                </option>
              ))}
            </select>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 3, flexShrink: 0 }}>
            <button
              type="button"
              className="btn xs"
              title="위젯 폰트 작게"
              onClick={() =>
                handleUpdateWorkspace({ ...ws, fontSizePx: clampNum(ws.fontSizePx - 1, 8, 24) })
              }
            >
              <Minus size={10} />
            </button>
            <span className="chip mono" style={{ fontSize: 10, padding: '1px 5px' }}>{ws.fontSizePx}px</span>
            <button
              type="button"
              className="btn xs"
              title="위젯 폰트 크게"
              onClick={() =>
                handleUpdateWorkspace({ ...ws, fontSizePx: clampNum(ws.fontSizePx + 1, 8, 24) })
              }
            >
              <Plus size={10} />
            </button>

            <button
              type="button"
              className="btn xs"
              title="현재 창 픽셀 좌표로 정규화"
              onClick={() => {
                const sz = stageSizeRef.current;
                handleUpdateWorkspace({
                  ...ws,
                  blocks: fitBlocksToCanvas(ws.blocks, sz.w, sz.h),
                });
              }}
            >
              <Maximize2 size={10} /> 맞춤
            </button>

            <button
              type="button"
              className="btn xs primary"
              onClick={() => handleToggleLock(true)}
              title="보기 모드로 잠금 (상단바/컨트롤 숨김)"
            >
              <Lock size={10} /> 잠금
            </button>
          </div>
        </div>
      )}

      {/* Upper Magnetic-Snap Widget Canvas */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          padding: '2px 3px',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        <CcpWidgetCanvas
          workspace={ws}
          selectedCenter={selectedCenter}
          summary={summary}
          centerDetail={centerDetail}
          nowSec={nowSec}
          favoriteCustomers={prefs.favoriteCustomers}
          warnWaitCount={warnWaitCount}
          warnWaitSec={warnWaitSec}
          warnSla={warnSla}
          layoutMode="free"
          detachedCompact
          allowCenterRowClick={false}
          gridContainerRef={stageRef}
          externalDropPreview={trayDrag?.preview || null}
          onStageResize={(sz) => {
            stageSizeRef.current = sz;
          }}
          onSelectCenter={onSelectCenter}
          onUpdateWorkspace={handleUpdateWorkspace}
          onBlockActivate={(id) => setDetailBlockId(id)}
        />
      </div>

      {/* UNLOCKED EDIT MODE ONLY: Ultra-slim Bottom Indicator Add Tray */}
      {!isLocked && (
        <div ref={trayRef} className="ccp-block-tray">
          <span style={{ fontSize: 10.5, color: 'var(--muted)', fontWeight: 600, whiteSpace: 'nowrap' }}>
            {unplacedIds.length > 0 ? '추가 (클릭/드래그):' : '테두리 크기조절 · 타이틀바 이동 · 클릭 세부설정'}
          </span>
          {unplacedIds.map((id) => (
            <div
              key={id}
              className="ccp-tray-chip"
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.preventDefault();
                setTrayDrag({
                  id,
                  startX: e.clientX,
                  startY: e.clientY,
                  curX: e.clientX,
                  curY: e.clientY,
                  moved: false,
                  preview: null,
                });
              }}
              title="클릭하여 자동 배치하거나 위 영역으로 드래그하세요"
            >
              <Plus size={10} /> {CCP_BLOCK_META[id].shortTitle}
            </div>
          ))}
        </div>
      )}

      {trayDrag?.moved && (
        <div
          style={{
            position: 'fixed',
            left: trayDrag.curX + 10,
            top: trayDrag.curY + 10,
            zIndex: 999,
            pointerEvents: 'none',
            padding: '4px 10px',
            borderRadius: 6,
            background: 'var(--primary)',
            color: 'var(--primary-fg)',
            fontSize: 11.5,
            fontWeight: 700,
            boxShadow: '0 4px 12px rgba(0,0,0,0.35)',
          }}
        >
          {CCP_BLOCK_META[trayDrag.id].shortTitle}
        </div>
      )}

      <CcpBlockDetailModal
        open={detailBlockId !== null}
        blockId={detailBlockId}
        prefs={prefs}
        summary={summary}
        centerDetail={centerDetail}
        onSavePrefs={onSavePrefs}
        onClose={() => setDetailBlockId(null)}
      />
    </div>
  );
};
