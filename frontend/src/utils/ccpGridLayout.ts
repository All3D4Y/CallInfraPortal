import { CcpBlockConfig, CcpBlockId, CcpWorkspaceConfig } from '../types/portal';

export const CCP_CANVAS_DEFAULT_W = 580;
export const CCP_CANVAS_DEFAULT_H = 340;
export const CCP_GAP = 6;
export const CCP_MIN_W = 88;
export const CCP_MIN_H = 38;
export const CCP_SNAP_TOL = 12;

// Exact CSS vertical chrome dimensions inside `.ccp-detached-shell` (synced with themes.css)
export const CCP_DETACHED_EDIT_CARD_PAD_V = 3;
export const CCP_DETACHED_LOCK_CARD_PAD_V = 1;
export const CCP_DETACHED_EDIT_TITLEBAR_H = 14;
export const CCP_DETACHED_EDIT_CARD_GAP = 2;
export const CCP_DETACHED_EDIT_CARD_CHROME_V =
  CCP_DETACHED_EDIT_CARD_PAD_V * 2 + CCP_DETACHED_EDIT_TITLEBAR_H + CCP_DETACHED_EDIT_CARD_GAP; // 22px
export const CCP_DETACHED_LOCK_CARD_CHROME_V = CCP_DETACHED_LOCK_CARD_PAD_V * 2; // 2px
export const CCP_DETACHED_CARD_CHROME_DIFF =
  CCP_DETACHED_EDIT_CARD_CHROME_V - CCP_DETACHED_LOCK_CARD_CHROME_V; // 20px

export const CCP_DETACHED_DEFAULT_OUTER_CHROME_H = 52;

export type ResizeHandle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

export interface PixelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SnapResult extends PixelRect {
  guideX: number | null;
  guideY: number | null;
}

export interface CcpOptionMeta {
  key: string;
  label: string;
  defaultVisible?: boolean;
}

export interface CcpBlockMetaDef {
  id: CcpBlockId;
  title: string;
  shortTitle: string;
  columns: CcpOptionMeta[];
  rowFilters: { value: string; label: string }[];
}

export const CCP_BLOCK_ORDER: CcpBlockId[] = ['kpi', 'centers', 'queues', 'agents', 'calls', 'sla'];

export const CCP_BLOCK_META: Record<CcpBlockId, CcpBlockMetaDef> = {
  kpi: {
    id: 'kpi',
    title: '핵심 실시간 KPI',
    shortTitle: '핵심 KPI',
    columns: [
      { key: 'waiting', label: '대기호', defaultVisible: true },
      { key: 'maxWait', label: '최장대기', defaultVisible: true },
      { key: 'agentsOnline', label: '로그인/대기', defaultVisible: true },
      { key: 'agentsBreakdown', label: '통화/후처리/이석', defaultVisible: true },
      { key: 'callsToday', label: '인입/응답/포기', defaultVisible: true },
      { key: 'sla', label: 'SLA', defaultVisible: true },
    ],
    rowFilters: [],
  },
  centers: {
    id: 'centers',
    title: '전 고객사 현황',
    shortTitle: '센터 종합',
    columns: [
      { key: 'customerName', label: '센터명', defaultVisible: true },
      { key: 'primaryAgentGroup', label: '대표그룹', defaultVisible: true },
      { key: 'loggedInAgents', label: '로그인', defaultVisible: true },
      { key: 'waitAgents', label: '대기', defaultVisible: true },
      { key: 'onCallAgents', label: '통화', defaultVisible: true },
      { key: 'acwAgents', label: '후처리', defaultVisible: true },
      { key: 'notReadyAgents', label: '총이석', defaultVisible: true },
      { key: 'reasonDetail', label: '휴/식/교/회/프', defaultVisible: true },
      { key: 'waitingCalls', label: '대기호', defaultVisible: true },
      { key: 'maxWait', label: '최장대기', defaultVisible: true },
      { key: 'enteredCalls', label: '인입', defaultVisible: true },
      { key: 'answeredCalls', label: '응답', defaultVisible: true },
      { key: 'abandonedCalls', label: '포기', defaultVisible: true },
      { key: 'answerRate', label: '응답률', defaultVisible: true },
      { key: 'sla', label: 'SLA', defaultVisible: true },
    ],
    rowFilters: [
      { value: 'ALL', label: '전체' },
      { value: 'LOGGED_IN', label: '로그인 있음만' },
      { value: 'TRAFFIC', label: '활성 트래픽만' },
      { value: 'ALERT', label: '경보만' },
      { value: 'FAVORITES', label: '관심 센터만' },
    ],
  },
  queues: {
    id: 'queues',
    title: '큐 / RSI / VQueue',
    shortTitle: '큐 · RSI/VQ',
    columns: [
      { key: 'objectType', label: '구분', defaultVisible: true },
      { key: 'objectId', label: 'ID', defaultVisible: false },
      { key: 'label', label: '오브젝트명', defaultVisible: true },
      { key: 'waitingCalls', label: '대기호', defaultVisible: true },
      { key: 'maxWait', label: '최장대기', defaultVisible: true },
      { key: 'enteredCalls', label: '인입', defaultVisible: true },
      { key: 'answeredCalls', label: '응답', defaultVisible: true },
      { key: 'abandonedCalls', label: '포기', defaultVisible: true },
      { key: 'answerRate', label: '응답률', defaultVisible: false },
      { key: 'sla', label: 'SLA', defaultVisible: true },
    ],
    rowFilters: [
      { value: 'ALL', label: '전체' },
      { value: 'ACTIVE_ONLY', label: '활성 큐만' },
      { value: 'RSI_ONLY', label: 'RSI만' },
      { value: 'VQ_ONLY', label: 'VQueue만' },
    ],
  },
  agents: {
    id: 'agents',
    title: '상담원 실시간 상태',
    shortTitle: '상담원 상태',
    columns: [
      { key: 'employeeId', label: '사번', defaultVisible: true },
      { key: 'name', label: '이름', defaultVisible: true },
      { key: 'loginId', label: 'Login-ID', defaultVisible: false },
      { key: 'placeDn', label: 'Place/내선', defaultVisible: false },
      { key: 'groups', label: '소속그룹', defaultVisible: false },
      { key: 'status', label: '상태', defaultVisible: true },
      { key: 'duration', label: '지속시간', defaultVisible: true },
    ],
    rowFilters: [
      { value: 'ACTIVE', label: '로그인만' },
      { value: 'ALL', label: '전체' },
      { value: 'WAIT', label: '대기만' },
      { value: 'CALL', label: '통화만' },
      { value: 'ACW', label: '후처리만' },
      { value: 'NR', label: '이석만' },
    ],
  },
  calls: {
    id: 'calls',
    title: '금일 콜 · AHT',
    shortTitle: '콜 · AHT',
    columns: [
      { key: 'entered', label: '인입', defaultVisible: true },
      { key: 'answered', label: '응답/응대율', defaultVisible: true },
      { key: 'abandoned', label: '포기/포기율', defaultVisible: true },
      { key: 'aht', label: '평균처리(AHT)', defaultVisible: true },
      { key: 'detailFooter', label: 'IB/OB·시간상세', defaultVisible: true },
    ],
    rowFilters: [],
  },
  sla: {
    id: 'sla',
    title: 'SLA · 경보',
    shortTitle: 'SLA · 경보',
    columns: [
      { key: 'slaGauge', label: 'SLA 게이지', defaultVisible: true },
      { key: 'alertWaiting', label: '대기호 경보', defaultVisible: true },
      { key: 'alertWaitTime', label: '최장대기 경보', defaultVisible: true },
      { key: 'alertSla', label: '목표 SLA 경보', defaultVisible: true },
    ],
    rowFilters: [],
  },
};

function defaultColumnsFor(id: CcpBlockId): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const col of CCP_BLOCK_META[id].columns) {
    out[col.key] = col.defaultVisible !== false;
  }
  return out;
}

export function createDefaultCcpWorkspace(): CcpWorkspaceConfig {
  return {
    fontSizePx: 12,
    fillWindow: true,
    compactMode: true,
    layoutLocked: false,
    blocks: {
      kpi: {
        id: 'kpi',
        visible: true,
        x: 0,
        y: 0,
        w: 708,
        h: 72,
        hideTitleBar: false,
        columns: defaultColumnsFor('kpi'),
        rowFilter: 'ALL',
      },
      centers: {
        id: 'centers',
        visible: false,
        x: 0,
        y: 78,
        w: 708,
        h: 342,
        hideTitleBar: false,
        columns: defaultColumnsFor('centers'),
        rowFilter: 'LOGGED_IN',
      },
      queues: {
        id: 'queues',
        visible: true,
        x: 0,
        y: 78,
        w: 351,
        h: 342,
        hideTitleBar: false,
        columns: defaultColumnsFor('queues'),
        rowFilter: 'ALL',
      },
      agents: {
        id: 'agents',
        visible: true,
        x: 357,
        y: 78,
        w: 351,
        h: 342,
        hideTitleBar: false,
        columns: defaultColumnsFor('agents'),
        rowFilter: 'ACTIVE',
      },
      calls: {
        id: 'calls',
        visible: false,
        x: 0,
        y: 252,
        w: 351,
        h: 168,
        hideTitleBar: false,
        columns: defaultColumnsFor('calls'),
        rowFilter: 'ALL',
      },
      sla: {
        id: 'sla',
        visible: false,
        x: 357,
        y: 252,
        w: 351,
        h: 168,
        hideTitleBar: false,
        columns: defaultColumnsFor('sla'),
        rowFilter: 'ALL',
      },
    },
  };
}

export function createPortalFixedWorkspace(): CcpWorkspaceConfig {
  const ws = createDefaultCcpWorkspace();
  ws.fontSizePx = 12;
  ws.compactMode = false;
  ws.layoutLocked = true;
  ws.blocks.calls.visible = true;
  ws.blocks.sla.visible = true;
  ws.blocks.queues.h = 190;
  ws.blocks.agents.h = 190;
  ws.blocks.calls.y = 274;
  ws.blocks.calls.h = 146;
  ws.blocks.sla.y = 274;
  ws.blocks.sla.h = 146;
  return ws;
}

export function clampNum(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, Math.round(val)));
}

export function clampPixelRect<T extends PixelRect>(b: T): T {
  const w = Math.max(CCP_MIN_W, Math.round(b.w || CCP_MIN_W));
  const h = Math.max(CCP_MIN_H, Math.round(b.h || CCP_MIN_H));
  const x = Math.max(0, Math.round(b.x || 0));
  const y = Math.max(0, Math.round(b.y || 0));
  return { ...b, x, y, w, h };
}

export function rectsOverlap(a: PixelRect, b: PixelRect, pad = 0): boolean {
  return (
    a.x < b.x + b.w + pad &&
    a.x + a.w + pad > b.x &&
    a.y < b.y + b.h + pad &&
    a.y + a.h + pad > b.y
  );
}

interface SnapCandidate {
  pos: number;
  guide: number;
}

function collectXGuides(others: PixelRect[], canvasW: number, edgePad: number): { left: SnapCandidate[]; right: SnapCandidate[] } {
  const left: SnapCandidate[] = [{ pos: 0, guide: 0 }];
  const right: SnapCandidate[] = [{ pos: canvasW, guide: canvasW }];
  for (const o of others) {
    left.push({ pos: o.x, guide: o.x });
    left.push({ pos: o.x + o.w + edgePad, guide: o.x + o.w });
    right.push({ pos: o.x + o.w, guide: o.x + o.w });
    right.push({ pos: o.x - edgePad, guide: o.x });
  }
  return { left, right };
}

function collectYGuides(others: PixelRect[], canvasH: number, edgePad: number): { top: SnapCandidate[]; bottom: SnapCandidate[] } {
  const top: SnapCandidate[] = [{ pos: 0, guide: 0 }];
  const bottom: SnapCandidate[] = [{ pos: canvasH, guide: canvasH }];
  for (const o of others) {
    top.push({ pos: o.y, guide: o.y });
    top.push({ pos: o.y + o.h + edgePad, guide: o.y + o.h });
    bottom.push({ pos: o.y + o.h, guide: o.y + o.h });
    bottom.push({ pos: o.y - edgePad, guide: o.y });
  }
  return { top, bottom };
}

export function snapMoveRect(
  rawX: number,
  rawY: number,
  w: number,
  h: number,
  others: PixelRect[],
  canvasW: number,
  canvasH: number
): SnapResult {
  const maxX = Math.max(0, canvasW - w);
  const clampedX = Math.max(0, Math.min(maxX, Math.round(rawX)));
  const clampedY = Math.max(0, Math.round(rawY));

  const xGuides = collectXGuides(others, canvasW, CCP_GAP);
  let bestDx = CCP_SNAP_TOL + 1;
  let finalX = clampedX;
  let guideX: number | null = null;

  for (const cand of xGuides.left) {
    const d = Math.abs(clampedX - cand.pos);
    if (d < bestDx && cand.pos >= 0 && cand.pos <= maxX) {
      bestDx = d;
      finalX = cand.pos;
      guideX = cand.guide;
    }
  }
  for (const cand of xGuides.right) {
    const targetLeft = cand.pos - w;
    const d = Math.abs(clampedX + w - cand.pos);
    if (d < bestDx && targetLeft >= 0 && targetLeft <= maxX) {
      bestDx = d;
      finalX = targetLeft;
      guideX = cand.guide;
    }
  }

  const yGuides = collectYGuides(others, canvasH, CCP_GAP);
  let bestDy = CCP_SNAP_TOL + 1;
  let finalY = clampedY;
  let guideY: number | null = null;

  for (const cand of yGuides.top) {
    const d = Math.abs(clampedY - cand.pos);
    if (d < bestDy && cand.pos >= 0) {
      bestDy = d;
      finalY = cand.pos;
      guideY = cand.guide;
    }
  }
  for (const cand of yGuides.bottom) {
    const targetTop = cand.pos - h;
    const d = Math.abs(clampedY + h - cand.pos);
    if (d < bestDy && targetTop >= 0) {
      bestDy = d;
      finalY = targetTop;
      guideY = cand.guide;
    }
  }

  return { x: Math.round(finalX), y: Math.round(finalY), w, h, guideX, guideY };
}

export function snapResizeRect(
  handle: ResizeHandle,
  orig: PixelRect,
  dx: number,
  dy: number,
  others: PixelRect[],
  canvasW: number,
  canvasH: number
): SnapResult {
  let x = orig.x;
  let y = orig.y;
  let right = orig.x + orig.w;
  let bottom = orig.y + orig.h;
  let guideX: number | null = null;
  let guideY: number | null = null;

  const xGuides = collectXGuides(others, canvasW, CCP_GAP);
  const yGuides = collectYGuides(others, canvasH, CCP_GAP);

  if (handle.includes('w')) {
    const rawL = Math.max(0, Math.min(right - CCP_MIN_W, Math.round(orig.x + dx)));
    let best = CCP_SNAP_TOL + 1;
    x = rawL;
    for (const c of xGuides.left) {
      const d = Math.abs(rawL - c.pos);
      if (d < best && c.pos >= 0 && right - c.pos >= CCP_MIN_W) {
        best = d;
        x = c.pos;
        guideX = c.guide;
      }
    }
  }

  if (handle.includes('e')) {
    const rawR = Math.max(x + CCP_MIN_W, Math.min(canvasW, Math.round(right + dx)));
    let best = CCP_SNAP_TOL + 1;
    right = rawR;
    for (const c of xGuides.right) {
      const d = Math.abs(rawR - c.pos);
      if (d < best && c.pos <= canvasW && c.pos - x >= CCP_MIN_W) {
        best = d;
        right = c.pos;
        guideX = c.guide;
      }
    }
  }

  if (handle.includes('n')) {
    const rawT = Math.max(0, Math.min(bottom - CCP_MIN_H, Math.round(orig.y + dy)));
    let best = CCP_SNAP_TOL + 1;
    y = rawT;
    for (const c of yGuides.top) {
      const d = Math.abs(rawT - c.pos);
      if (d < best && c.pos >= 0 && bottom - c.pos >= CCP_MIN_H) {
        best = d;
        y = c.pos;
        guideY = c.guide;
      }
    }
  }

  if (handle.includes('s')) {
    const maxB = Math.max(canvasH, y + CCP_MIN_H);
    const rawB = Math.max(y + CCP_MIN_H, Math.min(maxB, Math.round(bottom + dy)));
    let best = CCP_SNAP_TOL + 1;
    bottom = rawB;
    for (const c of yGuides.bottom) {
      const d = Math.abs(rawB - c.pos);
      if (d < best && c.pos - y >= CCP_MIN_H && c.pos <= maxB) {
        best = d;
        bottom = c.pos;
        guideY = c.guide;
      }
    }
  }

  return {
    x: Math.round(x),
    y: Math.round(y),
    w: Math.max(CCP_MIN_W, Math.round(right - x)),
    h: Math.max(CCP_MIN_H, Math.round(bottom - y)),
    guideX,
    guideY,
  };
}

export interface CoupledResizeResult {
  rects: Partial<Record<CcpBlockId, PixelRect>>;
  guideX: number | null;
  guideY: number | null;
}

function spansOverlap(a0: number, a1: number, b0: number, b1: number): boolean {
  return a0 < b1 && a1 > b0;
}

/**
 * Coupled Split-Sash Resize:
 * When dragging an edge/corner outward into adjacent neighbor blocks,
 * shrinks those neighbors' facing width/height cleanly in lockstep (down to CCP_MIN_W/H),
 * while allowing pure shrinking inward to create whitespace cleanly.
 */
export function computeCoupledResize(
  resizingId: CcpBlockId,
  handle: ResizeHandle,
  origRects: Partial<Record<CcpBlockId, PixelRect>>,
  activeIds: CcpBlockId[],
  dx: number,
  dy: number,
  canvasW: number,
  canvasH: number
): CoupledResizeResult {
  const origA = origRects[resizingId];
  const outRects: Partial<Record<CcpBlockId, PixelRect>> = {};
  for (const id of activeIds) {
    if (origRects[id]) outRects[id] = { ...origRects[id]! };
  }
  if (!origA) return { rects: outRects, guideX: null, guideY: null };

  const otherIds = activeIds.filter((id) => id !== resizingId && origRects[id]);
  let left = origA.x;
  let right = origA.x + origA.w;
  let top = origA.y;
  let bottom = origA.y + origA.h;
  let guideX: number | null = null;
  let guideY: number | null = null;

  const snapFilter = (
    cands: SnapCandidate[],
    skipPositions: number[],
    raw: number,
    valid: (pos: number) => boolean
  ): { val: number; guide: number | null } => {
    let best = CCP_SNAP_TOL + 1;
    let val = raw;
    let guide: number | null = null;
    for (const c of cands) {
      if (skipPositions.some((s) => Math.abs(c.pos - s) <= 2)) continue;
      if (!valid(c.pos)) continue;
      const d = Math.abs(raw - c.pos);
      if (d < best) {
        best = d;
        val = c.pos;
        guide = c.guide;
      }
    }
    return { val, guide };
  };

  // --- HORIZONTAL RESIZE ('w' / 'e') ---
  const v0 = origA.y;
  const v1 = origA.y + origA.h;

  if (handle.includes('w')) {
    const rawL = Math.max(0, Math.min(right - CCP_MIN_W, Math.round(origA.x + dx)));
    const pushLeftNeighbors = otherIds
      .map((id) => ({ id, r: origRects[id]! }))
      .filter(({ r }) => spansOverlap(v0, v1, r.y, r.y + r.h) && r.x + r.w <= origA.x + 10);

    // Prevent squishing any impacted neighbor below CCP_MIN_W
    let minAllowedL = 0;
    for (const { r } of pushLeftNeighbors) {
      if (rawL - CCP_GAP < r.x + r.w) {
        const minKeep = Math.min(CCP_MIN_W, r.w);
        minAllowedL = Math.max(minAllowedL, r.x + minKeep + CCP_GAP);
      }
    }
    const clampedL = Math.max(minAllowedL, Math.min(right - CCP_MIN_W, rawL));
    const nonPush = otherIds
      .filter((id) => !pushLeftNeighbors.some((n) => n.id === id))
      .map((id) => origRects[id]!);
    const xGuides = collectXGuides(nonPush, canvasW, CCP_GAP);
    const snapped = snapFilter(xGuides.left, [], clampedL, (p) => p >= minAllowedL && right - p >= CCP_MIN_W);
    left = snapped.val;
    guideX = snapped.guide;

    for (const { id, r } of pushLeftNeighbors) {
      if (left - CCP_GAP < r.x + r.w) {
        outRects[id] = {
          ...r,
          w: Math.max(CCP_MIN_W, left - CCP_GAP - r.x),
        };
      }
    }
  }

  if (handle.includes('e')) {
    const rawR = Math.max(left + CCP_MIN_W, Math.min(canvasW, Math.round(origA.x + origA.w + dx)));
    const pushRightNeighbors = otherIds
      .map((id) => ({ id, r: origRects[id]! }))
      .filter(({ r }) => spansOverlap(v0, v1, r.y, r.y + r.h) && r.x >= origA.x + origA.w - 10);

    let maxAllowedR = canvasW;
    for (const { r } of pushRightNeighbors) {
      if (rawR + CCP_GAP > r.x) {
        const minKeep = Math.min(CCP_MIN_W, r.w);
        maxAllowedR = Math.min(maxAllowedR, r.x + r.w - minKeep - CCP_GAP);
      }
    }
    const clampedR = Math.max(left + CCP_MIN_W, Math.min(maxAllowedR, rawR));
    const nonPush = otherIds
      .filter((id) => !pushRightNeighbors.some((n) => n.id === id))
      .map((id) => origRects[id]!);
    const xGuides = collectXGuides(nonPush, canvasW, CCP_GAP);
    const snapped = snapFilter(xGuides.right, [], clampedR, (p) => p <= maxAllowedR && p - left >= CCP_MIN_W);
    right = snapped.val;
    guideX = snapped.guide;

    for (const { id, r } of pushRightNeighbors) {
      if (right + CCP_GAP > r.x) {
        const nextX = right + CCP_GAP;
        outRects[id] = {
          ...r,
          x: nextX,
          w: Math.max(CCP_MIN_W, r.x + r.w - nextX),
        };
      }
    }
  }

  // --- VERTICAL RESIZE ('n' / 's') ---
  // Check horizontal overlap against A's current horizontal span (supports corner drags cleanly!)
  if (handle.includes('n')) {
    const rawT = Math.max(0, Math.min(bottom - CCP_MIN_H, Math.round(origA.y + dy)));
    const pushTopNeighbors = otherIds
      .map((id) => {
        const cur = outRects[id]!;
        return { id, orig: origRects[id]!, cur };
      })
      .filter(({ cur, orig }) => spansOverlap(left, right, cur.x, cur.x + cur.w) && orig.y + orig.h <= origA.y + 10);

    let minAllowedT = 0;
    for (const { orig } of pushTopNeighbors) {
      if (rawT - CCP_GAP < orig.y + orig.h) {
        const minKeep = Math.min(CCP_MIN_H, orig.h);
        minAllowedT = Math.max(minAllowedT, orig.y + minKeep + CCP_GAP);
      }
    }
    const clampedT = Math.max(minAllowedT, Math.min(bottom - CCP_MIN_H, rawT));
    const nonPush = otherIds
      .filter((id) => !pushTopNeighbors.some((n) => n.id === id))
      .map((id) => origRects[id]!);
    const yGuides = collectYGuides(nonPush, canvasH, CCP_GAP);
    const snapped = snapFilter(yGuides.top, [], clampedT, (p) => p >= minAllowedT && bottom - p >= CCP_MIN_H);
    top = snapped.val;
    guideY = snapped.guide;

    for (const { id, orig, cur } of pushTopNeighbors) {
      if (top - CCP_GAP < orig.y + orig.h) {
        outRects[id] = {
          ...cur,
          h: Math.max(CCP_MIN_H, top - CCP_GAP - orig.y),
        };
      }
    }
  }

  if (handle.includes('s')) {
    const maxCanvasB = Math.max(canvasH, top + CCP_MIN_H);
    const rawB = Math.max(top + CCP_MIN_H, Math.min(maxCanvasB, Math.round(origA.y + origA.h + dy)));
    const pushBottomNeighbors = otherIds
      .map((id) => {
        const cur = outRects[id]!;
        return { id, orig: origRects[id]!, cur };
      })
      .filter(({ cur, orig }) => spansOverlap(left, right, cur.x, cur.x + cur.w) && orig.y >= origA.y + origA.h - 10);

    let maxAllowedB = maxCanvasB;
    for (const { orig } of pushBottomNeighbors) {
      if (rawB + CCP_GAP > orig.y) {
        const minKeep = Math.min(CCP_MIN_H, orig.h);
        maxAllowedB = Math.min(maxAllowedB, orig.y + orig.h - minKeep - CCP_GAP);
      }
    }
    const clampedB = Math.max(top + CCP_MIN_H, Math.min(maxAllowedB, rawB));
    const nonPush = otherIds
      .filter((id) => !pushBottomNeighbors.some((n) => n.id === id))
      .map((id) => origRects[id]!);
    const yGuides = collectYGuides(nonPush, canvasH, CCP_GAP);
    const snapped = snapFilter(yGuides.bottom, [], clampedB, (p) => p <= maxAllowedB && p - top >= CCP_MIN_H);
    bottom = snapped.val;
    guideY = snapped.guide;

    for (const { id, orig, cur } of pushBottomNeighbors) {
      if (bottom + CCP_GAP > orig.y) {
        const nextY = bottom + CCP_GAP;
        outRects[id] = {
          ...cur,
          y: nextY,
          h: Math.max(CCP_MIN_H, orig.y + orig.h - nextY),
        };
      }
    }
  }

  outRects[resizingId] = {
    x: Math.round(left),
    y: Math.round(top),
    w: Math.max(CCP_MIN_W, Math.round(right - left)),
    h: Math.max(CCP_MIN_H, Math.round(bottom - top)),
  };

  return { rects: outRects, guideX, guideY };
}

export function resolvePixelOverlaps(
  blocks: Record<CcpBlockId, CcpBlockConfig>,
  priorityId?: CcpBlockId,
  canvasW = CCP_CANVAS_DEFAULT_W
): Record<CcpBlockId, CcpBlockConfig> {
  const activeIds = getVisibleBlockIds(blocks);
  const placed: CcpBlockConfig[] = [];

  if (priorityId && blocks[priorityId]?.visible) {
    placed.push(clampPixelRect(blocks[priorityId]));
  }

  const rest = activeIds
    .filter((id) => id !== priorityId)
    .map((id) => clampPixelRect(blocks[id]))
    .sort((a, b) => a.y - b.y || a.x - b.x);

  for (const item of rest) {
    let cur = { ...item };
    let guard = 0;
    while (guard < 80) {
      const hit = placed.find((p) => rectsOverlap(cur, p, 2));
      if (!hit) break;
      const rightCandidate = { ...cur, x: hit.x + hit.w + CCP_GAP };
      if (rightCandidate.x + rightCandidate.w <= Math.max(canvasW, hit.x + hit.w + CCP_GAP + cur.w) &&
          rightCandidate.x + rightCandidate.w <= canvasW &&
          !placed.some((p) => rectsOverlap(rightCandidate, p, 2))) {
        cur = rightCandidate;
        break;
      }
      cur = { ...cur, y: hit.y + hit.h + CCP_GAP };
      guard += 1;
    }
    placed.push(clampPixelRect(cur));
  }

  const out = { ...blocks };
  for (const p of placed) out[p.id] = p;
  return out;
}

export function addBlockToWorkspace(
  blocks: Record<CcpBlockId, CcpBlockConfig>,
  addId: CcpBlockId,
  dropX?: number,
  dropY?: number,
  canvasW = CCP_CANVAS_DEFAULT_W,
  canvasH = CCP_CANVAS_DEFAULT_H
): Record<CcpBlockId, CcpBlockConfig> {
  const existing = getVisibleBlockIds(blocks)
    .filter((id) => id !== addId)
    .map((id) => blocks[id]);
  const target = blocks[addId];

  const effW = Math.max(CCP_MIN_W, Math.min(canvasW, addId === 'kpi' ? canvasW : existing.length === 0 ? canvasW : Math.min(target.w || 350, Math.floor(canvasW / 2))));
  const effH = Math.max(CCP_MIN_H, addId === 'kpi' ? 72 : Math.min(target.h || 220, Math.max(160, Math.floor(canvasH * 0.55))));

  let chosenX = 0;
  let chosenY = 0;

  if (typeof dropX === 'number' && typeof dropY === 'number') {
    const snapped = snapMoveRect(dropX, dropY, effW, effH, existing, canvasW, canvasH);
    chosenX = snapped.x;
    chosenY = snapped.y;
  } else {
    // Auto-place cleanly into first non-overlapping spot (scan left/right/down)
    const maxY = existing.reduce((m, b) => Math.max(m, b.y + b.h + CCP_GAP), 0);
    const stepX = Math.max(24, Math.floor((canvasW - effW) / 4));
    let placed = false;
    for (let y = 0; y <= maxY && !placed; y += 24) {
      const xs = Array.from(new Set([0, ...existing.map((b) => b.x + b.w + CCP_GAP), stepX, Math.max(0, canvasW - effW)])).sort((a, b) => a - b);
      for (const x of xs) {
        if (x + effW > canvasW) continue;
        const cand = { x, y, w: effW, h: effH };
        if (!existing.some((b) => rectsOverlap(cand, b, CCP_GAP - 1))) {
          chosenX = x;
          chosenY = y;
          placed = true;
          break;
        }
      }
    }
    if (!placed) {
      chosenX = 0;
      chosenY = maxY;
    }
  }

  const next = {
    ...blocks,
    [addId]: clampPixelRect({
      ...target,
      visible: true,
      x: chosenX,
      y: chosenY,
      w: effW,
      h: effH,
    }),
  };
  return resolvePixelOverlaps(next, addId, canvasW);
}

export function removeBlockFromWorkspace(
  blocks: Record<CcpBlockId, CcpBlockConfig>,
  removeId: CcpBlockId
): Record<CcpBlockId, CcpBlockConfig> {
  return {
    ...blocks,
    [removeId]: { ...blocks[removeId], visible: false },
  };
}

export function fitBlocksToCanvas(
  blocks: Record<CcpBlockId, CcpBlockConfig>,
  canvasW: number,
  canvasH: number
): Record<CcpBlockId, CcpBlockConfig> {
  const visIds = getVisibleBlockIds(blocks);
  if (visIds.length === 0 || canvasW < 150 || canvasH < 80) return blocks;
  const list = visIds.map((id) => blocks[id]);
  const maxRight = Math.max(...list.map((b) => b.x + b.w));
  const maxBottom = Math.max(...list.map((b) => b.y + b.h));
  if (maxRight <= 0 || maxBottom <= 0) return blocks;

  const rx = canvasW / maxRight;
  const ry = canvasH / maxBottom;
  const next = { ...blocks };
  for (const b of list) {
    const nx = Math.round(b.x * rx);
    const ny = Math.round(b.y * ry);
    const nr = b.x + b.w >= maxRight - 4 ? canvasW : Math.round((b.x + b.w) * rx);
    const nb = b.y + b.h >= maxBottom - 4 ? canvasH : Math.round((b.y + b.h) * ry);
    next[b.id] = clampPixelRect({
      ...b,
      x: nx,
      y: ny,
      w: Math.max(CCP_MIN_W, nr - nx),
      h: Math.max(CCP_MIN_H, nb - ny),
    });
  }
  return resolvePixelOverlaps(next, undefined, canvasW);
}

export function getVisibleBlockIds(blocks: Record<CcpBlockId, CcpBlockConfig>): CcpBlockId[] {
  return CCP_BLOCK_ORDER.filter((id) => blocks[id]?.visible);
}

export function computeWhitespacePreservingScale(
  blocks: Record<CcpBlockId, CcpBlockConfig>,
  activeIds: CcpBlockId[],
  viewportW: number,
  viewportH: number
): { scaleX: number; scaleY: number; usedW: number; usedH: number } {
  if (activeIds.length === 0) {
    return { scaleX: 1, scaleY: 1, usedW: 0, usedH: 0 };
  }
  const usedW = Math.max(1, ...activeIds.map((id) => blocks[id].x + blocks[id].w));
  const usedH = Math.max(1, ...activeIds.map((id) => blocks[id].y + blocks[id].h));
  const scaleX = viewportW > 40 ? viewportW / usedW : 1;
  const scaleY = viewportH > 40 ? viewportH / usedH : 1;
  return { scaleX, scaleY, usedW, usedH };
}

export interface ProjectedLockRect extends PixelRect {
  right: number;
  bottom: number;
}

export interface DetachedLockLayoutResult {
  lockRects: Partial<Record<CcpBlockId, ProjectedLockRect>>;
  editUsedW: number;
  editUsedH: number;
  lockUsedW: number;
  lockUsedH: number;
  cardsDeltaH: number;
}

export function computeDetachedLockLayout(
  blocks: Record<CcpBlockId, CcpBlockConfig>,
  activeIds: CcpBlockId[],
  refEditW: number,
  refEditH: number,
  cardChromeDiff = CCP_DETACHED_CARD_CHROME_DIFF
): DetachedLockLayoutResult {
  if (activeIds.length === 0) {
    return {
      lockRects: {},
      editUsedW: refEditW,
      editUsedH: refEditH,
      lockUsedW: refEditW,
      lockUsedH: refEditH,
      cardsDeltaH: 0,
    };
  }

  const rawUsedW = Math.max(1, ...activeIds.map((id) => blocks[id].x + blocks[id].w));
  const rawUsedH = Math.max(1, ...activeIds.map((id) => blocks[id].y + blocks[id].h));
  const safeW = refEditW > 40 ? refEditW : rawUsedW;
  const safeH = refEditH > 40 ? refEditH : rawUsedH;
  const sx = safeW / rawUsedW;
  const sy = safeH / rawUsedH;

  const editRects: Partial<Record<CcpBlockId, ProjectedLockRect>> = {};
  for (const id of activeIds) {
    const b = blocks[id];
    const ex = Math.round(b.x * sx);
    const ey = Math.round(b.y * sy);
    const er = Math.round((b.x + b.w) * sx);
    const eb = Math.round((b.y + b.h) * sy);
    editRects[id] = {
      x: ex,
      y: ey,
      w: Math.max(40, er - ex),
      h: Math.max(24, eb - ey),
      right: er,
      bottom: eb,
    };
  }

  const ordered = [...activeIds].sort(
    (a, b) => editRects[a]!.y - editRects[b]!.y || editRects[a]!.x - editRects[b]!.x
  );

  const lockRects: Partial<Record<CcpBlockId, ProjectedLockRect>> = {};
  const placedIds: CcpBlockId[] = [];

  for (const id of ordered) {
    const e = editRects[id]!;
    const minLockedH = Math.max(18, e.h - cardChromeDiff);
    const above = placedIds.filter((pid) => {
      const pe = editRects[pid]!;
      return pe.bottom <= e.y + 4 && pe.x < e.right - 2 && pe.right > e.x + 2;
    });

    const lockY =
      above.length === 0
        ? e.y
        : Math.max(
            ...above.map((pid) => {
              const pe = editRects[pid]!;
              const pl = lockRects[pid]!;
              const gap = Math.max(0, e.y - pe.bottom);
              return pl.bottom + gap;
            })
          );

    lockRects[id] = {
      x: e.x,
      y: lockY,
      w: e.w,
      h: minLockedH,
      right: e.right,
      bottom: lockY + minLockedH,
    };
    placedIds.push(id);
  }

  const lockUsedW = Math.max(1, ...activeIds.map((id) => lockRects[id]!.right));
  const lockUsedH = Math.max(1, ...activeIds.map((id) => lockRects[id]!.bottom));
  const editMaxBottom = Math.max(1, ...activeIds.map((id) => editRects[id]!.bottom));
  const cardsDeltaH = Math.max(0, editMaxBottom - lockUsedH);

  return {
    lockRects,
    editUsedW: safeW,
    editUsedH: editMaxBottom,
    lockUsedW,
    lockUsedH,
    cardsDeltaH,
  };
}

export function estimateLockToEditCardsDeltaH(
  blocks: Record<CcpBlockId, CcpBlockConfig>,
  activeIds: CcpBlockId[],
  stageW: number,
  lockStageH: number,
  cardChromeDiff = CCP_DETACHED_CARD_CHROME_DIFF
): number {
  if (activeIds.length === 0 || lockStageH <= 0) return 0;
  let delta = cardChromeDiff;
  for (let i = 0; i < 4; i++) {
    const proj = computeDetachedLockLayout(blocks, activeIds, stageW, lockStageH + delta, cardChromeDiff);
    delta = proj.cardsDeltaH;
  }
  return delta;
}

export function mergeCcpWorkspace(
  raw?: Partial<CcpWorkspaceConfig> | null,
  legacyWidgets?: Partial<{ queues: boolean; agents: boolean; calls: boolean; sla: boolean }> | null
): CcpWorkspaceConfig {
  const def = createDefaultCcpWorkspace();
  if (!raw || typeof raw !== 'object') {
    if (legacyWidgets && typeof legacyWidgets === 'object') {
      for (const k of ['queues', 'agents', 'calls', 'sla'] as const) {
        if (typeof legacyWidgets[k] === 'boolean') {
          def.blocks[k].visible = Boolean(legacyWidgets[k]);
        }
      }
    }
    return def;
  }

  const outBlocks = { ...def.blocks };
  const rawBlocks = raw.blocks && typeof raw.blocks === 'object' ? raw.blocks : {};
  for (const id of CCP_BLOCK_ORDER) {
    const rb = (rawBlocks as Record<string, Partial<CcpBlockConfig>>)[id];
    const db = def.blocks[id];
    if (rb && typeof rb === 'object') {
      // Seamless migration if stored values were 12-column grid units (w <= 24 && h <= 24)
      const isOldGrid =
        typeof rb.w === 'number' &&
        typeof rb.h === 'number' &&
        rb.w <= 24 &&
        rb.h <= 24;

      const x = isOldGrid ? Math.round(((rb.x || 0) / 12) * CCP_CANVAS_DEFAULT_W) : (rb.x ?? db.x);
      const y = isOldGrid ? Math.round(((rb.y || 0) / 10) * CCP_CANVAS_DEFAULT_H) : (rb.y ?? db.y);
      const w = isOldGrid
        ? Math.max(CCP_MIN_W, Math.round(((rb.w || 6) / 12) * CCP_CANVAS_DEFAULT_W) - 4)
        : (rb.w ?? db.w);
      const h = isOldGrid
        ? Math.max(CCP_MIN_H, Math.round(((rb.h || 5) / 10) * CCP_CANVAS_DEFAULT_H) - 4)
        : (rb.h ?? db.h);

      outBlocks[id] = clampPixelRect({
        ...db,
        ...rb,
        id,
        x,
        y,
        w,
        h,
        hideTitleBar: Boolean(rb.hideTitleBar),
        columns: {
          ...db.columns,
          ...(rb.columns && typeof rb.columns === 'object' ? rb.columns : {}),
        },
        fontSizePx:
          typeof rb.fontSizePx === 'number' && Number.isFinite(rb.fontSizePx)
            ? clampNum(rb.fontSizePx, 8, 24)
            : undefined,
      });
    }
  }

  return {
    fontSizePx: typeof raw.fontSizePx === 'number' ? clampNum(raw.fontSizePx, 8, 24) : def.fontSizePx,
    fillWindow: typeof raw.fillWindow === 'boolean' ? raw.fillWindow : def.fillWindow,
    compactMode: typeof raw.compactMode === 'boolean' ? raw.compactMode : def.compactMode,
    layoutLocked: typeof raw.layoutLocked === 'boolean' ? raw.layoutLocked : def.layoutLocked,
    blocks: outBlocks,
  };
}
