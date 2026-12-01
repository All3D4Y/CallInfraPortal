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
  CCP_MIN_H,
  CCP_MIN_W,
  addBlockToWorkspace,
  clampNum,
  computeWhitespacePreservingScale,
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
    const { scaleX, scaleY } = computeWhitespacePreservingScale(
      curWs.blocks,
      visIds,
      rect.width,
      rect.height
    );

    const cfg = curWs.blocks[id];
    const w = Math.max(CCP_MIN_W, Math.min(rect.width, id === 'kpi' ? rect.width : cfg.w || 350));
    const h = Math.max(CCP_MIN_H, Math.min(rect.height, id === 'kpi' ? 72 : cfg.h || 220));
    const rawX = (clientX - rect.left) / (scaleX || 1) - w / 2;
    const rawY = (clientY - rect.top) / (scaleY || 1) - 16;

    const others = visIds.map((k) => curWs.blocks[k]);
    const snap = snapMoveRect(rawX, rawY, w, h, others, rect.width, rect.height);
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
      setTrayDrag(null);
      if (!cur) return;
      if (!cur.moved) {
        ctx.handleUpdateWorkspace({
          ...ctx.ws,
          blocks: addBlockToWorkspace(ctx.ws.blocks, cur.id, undefined, undefined, sz.w, sz.h),
        });
        return;
      }
      const slot = computeDropSlot(cur.id, ev.clientX, ev.clientY);
      if (slot) {
        ctx.handleUpdateWorkspace({
          ...ctx.ws,
          blocks: addBlockToWorkspace(ctx.ws.blocks, cur.id, slot.x, slot.y, sz.w, sz.h),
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
            style={{ opacity: 0.92, boxShadow: '0 2px 8px rgba(0,0,0,0.3)' }}
            onClick={() => handleUpdateWorkspace({ ...ws, layoutLocked: false })}
            title="수정 모드로 전환"
          >
            <Unlock size={11} /> 수정
          </button>
        </div>
      )}

      {/* UNLOCKED EDIT MODE: Minimal Top Bar */}
      {!isLocked && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 6,
            padding: '4px 8px',
            background: 'var(--header-bg)',
            borderBottom: '1px solid var(--border)',
            flexShrink: 0,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
            <span
              style={{
                width: 7,
                height: 7,
                borderRadius: '50%',
                background: summary?.statServerConnected && streamConnected ? 'var(--oxe)' : 'var(--warn-fg)',
                flexShrink: 0,
              }}
              title={summary?.statServerConnected && streamConnected ? '실시간 연결됨' : '연결중'}
            />
            <select
              className="select sm"
              style={{ width: 175, height: 24, fontSize: 11.5, padding: '1px 6px' }}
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

          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <button
              type="button"
              className="btn xs"
              title="위젯 창 폰트 작게 (CCP 메뉴에 영향 없음)"
              onClick={() =>
                handleUpdateWorkspace({ ...ws, fontSizePx: clampNum(ws.fontSizePx - 1, 8, 24) })
              }
            >
              <Minus size={10} />
            </button>
            <span className="chip mono" style={{ fontSize: 10.5 }}>{ws.fontSizePx}px</span>
            <button
              type="button"
              className="btn xs"
              title="위젯 창 폰트 크게 (CCP 메뉴에 영향 없음)"
              onClick={() =>
                handleUpdateWorkspace({ ...ws, fontSizePx: clampNum(ws.fontSizePx + 1, 8, 24) })
              }
            >
              <Plus size={10} />
            </button>

            <button
              type="button"
              className="btn xs"
              title="현재 창 크기에 여백 없이 꽉 채우기"
              onClick={() => {
                const sz = stageSizeRef.current;
                handleUpdateWorkspace({
                  ...ws,
                  blocks: fitBlocksToCanvas(ws.blocks, sz.w, sz.h),
                });
              }}
            >
              <Maximize2 size={10} /> 창 맞춤
            </button>

            <button
              type="button"
              className="btn xs primary"
              onClick={() => handleUpdateWorkspace({ ...ws, layoutLocked: true })}
              title="보기 모드로 잠금 (상단바/컨트롤 숨김)"
            >
              <Lock size={11} /> 잠금
            </button>
          </div>
        </div>
      )}

      {/* Upper Magnetic-Snap Widget Canvas */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          padding: isLocked ? 3 : 6,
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

      {/* UNLOCKED EDIT MODE ONLY: Bottom Indicator Add Tray */}
      {!isLocked && (
        <div className="ccp-block-tray">
          <span style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 600, whiteSpace: 'nowrap' }}>
            {unplacedIds.length > 0 ? '추가할 지표 (클릭/드래그):' : '테두리 8방향 크기조절 · 타이틀바 스냅 이동 · 클릭 시 열/행 설정'}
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
              <Plus size={11} /> {CCP_BLOCK_META[id].shortTitle}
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
