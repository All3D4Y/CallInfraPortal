import { CcpBlockConfig, CcpBlockId, CcpWorkspaceConfig } from '../types/portal';

export const CCP_GRID_COLS = 12;
export const CCP_MIN_W = 2;
export const CCP_MAX_W = 12;
export const CCP_MIN_H = 2;
export const CCP_MAX_H = 16;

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
        w: 12,
        h: 2,
        hideTitleBar: false,
        columns: defaultColumnsFor('kpi'),
        rowFilter: 'ALL',
      },
      centers: {
        id: 'centers',
        visible: false,
        x: 0,
        y: 2,
        w: 12,
        h: 6,
        hideTitleBar: false,
        columns: defaultColumnsFor('centers'),
        rowFilter: 'LOGGED_IN',
      },
      queues: {
        id: 'queues',
        visible: true,
        x: 0,
        y: 2,
        w: 6,
        h: 6,
        hideTitleBar: false,
        columns: defaultColumnsFor('queues'),
        rowFilter: 'ALL',
      },
      agents: {
        id: 'agents',
        visible: true,
        x: 6,
        y: 2,
        w: 6,
        h: 6,
        hideTitleBar: false,
        columns: defaultColumnsFor('agents'),
        rowFilter: 'ACTIVE',
      },
      calls: {
        id: 'calls',
        visible: false,
        x: 0,
        y: 8,
        w: 6,
        h: 3,
        hideTitleBar: false,
        columns: defaultColumnsFor('calls'),
        rowFilter: 'ALL',
      },
      sla: {
        id: 'sla',
        visible: false,
        x: 6,
        y: 8,
        w: 6,
        h: 3,
        hideTitleBar: false,
        columns: defaultColumnsFor('sla'),
        rowFilter: 'ALL',
      },
    },
  };
}

export function clampNum(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, Math.round(val)));
}

export function clampBlockRect<T extends { x: number; y: number; w: number; h: number }>(b: T): T {
  const w = clampNum(b.w, CCP_MIN_W, CCP_MAX_W);
  const h = clampNum(b.h, CCP_MIN_H, CCP_MAX_H);
  const x = clampNum(b.x, 0, CCP_GRID_COLS - w);
  const y = Math.max(0, Math.round(b.y));
  return { ...b, x, y, w, h };
}

export function rectsOverlap(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number }
): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export function compactVertical<T extends { id: string; x: number; y: number; w: number; h: number }>(list: T[]): T[] {
  const sorted = [...list].map(clampBlockRect).sort((a, b) => a.y - b.y || a.x - b.x);
  const placed: T[] = [];
  for (const item of sorted) {
    let nextY = item.y;
    while (nextY > 0) {
      const candidate = { ...item, y: nextY - 1 };
      if (placed.some((p) => rectsOverlap(candidate, p))) break;
      nextY -= 1;
    }
    placed.push({ ...item, y: nextY });
  }
  return placed;
}

export function resolveCollisions<T extends { id: string; x: number; y: number; w: number; h: number }>(
  list: T[],
  priorityId?: string
): T[] {
  const normalized = list.map(clampBlockRect);
  const placed: T[] = [];

  if (priorityId) {
    const prio = normalized.find((b) => b.id === priorityId);
    if (prio) placed.push({ ...prio });
  }

  const rest = normalized
    .filter((b) => b.id !== priorityId)
    .sort((a, b) => a.y - b.y || a.x - b.x);

  for (const item of rest) {
    let cur = { ...item };
    let guard = 0;
    while (guard < 200) {
      const hit = placed.find((p) => rectsOverlap(cur, p));
      if (!hit) break;
      cur = { ...cur, y: hit.y + hit.h };
      guard += 1;
    }
    placed.push(cur);
  }

  if (!priorityId) return compactVertical(placed);

  const prioBlock = placed.find((b) => b.id === priorityId);
  const prioY = prioBlock?.y ?? 0;
  const compacted = compactVertical(placed);
  const movedPrio = compacted.find((b) => b.id === priorityId);
  if (movedPrio && movedPrio.y <= prioY) return compacted;
  return placed;
}

export function moveBlockInMap(
  blocks: Record<CcpBlockId, CcpBlockConfig>,
  activeIds: CcpBlockId[],
  moveId: CcpBlockId,
  targetX: number,
  targetY: number
): Record<CcpBlockId, CcpBlockConfig> {
  const activeSet = new Set(activeIds);
  const moving = blocks[moveId];
  if (!moving) return blocks;

  const oldRect = { ...moving };
  const clampedTarget = clampBlockRect({ ...moving, x: targetX, y: targetY });
  const activeList = activeIds.map((id) => blocks[id]);
  const overlapping = activeList.filter((b) => b.id !== moveId && rectsOverlap(clampedTarget, b));

  if (overlapping.length === 1) {
    const other = overlapping[0];
    const swappedOther = clampBlockRect({ ...other, x: oldRect.x, y: oldRect.y });
    const otherHits = activeList.some(
      (b) => b.id !== moveId && b.id !== other.id && rectsOverlap(swappedOther, b)
    );
    if (!otherHits && swappedOther.w <= CCP_GRID_COLS - swappedOther.x) {
      const next = { ...blocks };
      next[moveId] = { ...moving, x: clampedTarget.x, y: clampedTarget.y };
      next[other.id] = swappedOther;
      const resolved = resolveCollisions(activeIds.map((id) => next[id]), moveId);
      for (const r of resolved) next[r.id] = r;
      return next;
    }
  }

  const nextActive = activeList.map((b) =>
    b.id === moveId ? { ...b, x: clampedTarget.x, y: clampedTarget.y } : b
  );
  const resolved = resolveCollisions(nextActive, moveId);
  const out = { ...blocks };
  for (const r of resolved) {
    if (activeSet.has(r.id)) out[r.id] = r;
  }
  return out;
}

export function resizeBlockInMap(
  blocks: Record<CcpBlockId, CcpBlockConfig>,
  activeIds: CcpBlockId[],
  resizeId: CcpBlockId,
  newW: number,
  newH: number
): Record<CcpBlockId, CcpBlockConfig> {
  const target = blocks[resizeId];
  if (!target) return blocks;
  const clampedW = clampNum(newW, CCP_MIN_W, CCP_GRID_COLS - target.x);
  const clampedH = clampNum(newH, CCP_MIN_H, CCP_MAX_H);

  const nextActive = activeIds.map((id) =>
    id === resizeId ? { ...blocks[id], w: clampedW, h: clampedH } : blocks[id]
  );
  const resolved = resolveCollisions(nextActive, resizeId);
  const out = { ...blocks };
  for (const r of resolved) out[r.id] = r;
  return out;
}

export function addBlockToWorkspace(
  blocks: Record<CcpBlockId, CcpBlockConfig>,
  addId: CcpBlockId,
  dropX?: number,
  dropY?: number
): Record<CcpBlockId, CcpBlockConfig> {
  const existingVisible = CCP_BLOCK_ORDER.filter((id) => blocks[id].visible && id !== addId).map(
    (id) => blocks[id]
  );
  const target = blocks[addId];
  const defW = addId === 'kpi' ? 12 : existingVisible.length === 0 ? 12 : clampNum(target.w || 6, 4, 12);
  const defH = addId === 'kpi' ? 2 : clampNum(target.h || 5, 3, 10);

  let chosenX = 0;
  let chosenY = 0;

  if (typeof dropX === 'number' && typeof dropY === 'number') {
    chosenX = clampNum(dropX, 0, CCP_GRID_COLS - defW);
    chosenY = Math.max(0, Math.round(dropY));
  } else {
    // Auto-place into earliest non-overlapping slot across rows so blocks fill rectangle tightly
    let maxY = 0;
    for (const b of existingVisible) {
      if (b.y + b.h > maxY) maxY = b.y + b.h;
    }
    let placed = false;
    for (let y = 0; y <= maxY && !placed; y++) {
      for (let x = 0; x <= CCP_GRID_COLS - defW; x += 2) {
        const cand = { x, y, w: defW, h: defH };
        if (!existingVisible.some((b) => rectsOverlap(cand, b))) {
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

  const nextBlock: CcpBlockConfig = clampBlockRect({
    ...target,
    visible: true,
    x: chosenX,
    y: chosenY,
    w: defW,
    h: defH,
  });

  const allNext = [...existingVisible, nextBlock];
  const resolved = resolveCollisions(allNext, addId);
  const out = { ...blocks };
  for (const r of resolved) out[r.id] = r;
  return out;
}

export function removeBlockFromWorkspace(
  blocks: Record<CcpBlockId, CcpBlockConfig>,
  removeId: CcpBlockId
): Record<CcpBlockId, CcpBlockConfig> {
  const out = {
    ...blocks,
    [removeId]: { ...blocks[removeId], visible: false },
  };
  const remaining = CCP_BLOCK_ORDER.filter((id) => out[id].visible).map((id) => out[id]);
  const compacted = compactVertical(remaining);
  for (const r of compacted) out[r.id] = r;
  return out;
}

export function getVisibleBlockIds(blocks: Record<CcpBlockId, CcpBlockConfig>): CcpBlockId[] {
  return CCP_BLOCK_ORDER.filter((id) => blocks[id]?.visible);
}

export function computeVisualLayout(
  blocks: Record<CcpBlockId, CcpBlockConfig>,
  activeIds: CcpBlockId[]
): { rects: Map<CcpBlockId, { x: number; y: number; w: number; h: number }>; maxRow: number } {
  const activeList = activeIds.map((id) => blocks[id]);
  const compacted = compactVertical(resolveCollisions(activeList));
  const rects = new Map<CcpBlockId, { x: number; y: number; w: number; h: number }>();
  let maxRow = 2;
  for (const b of compacted) {
    rects.set(b.id, { x: b.x, y: b.y, w: b.w, h: b.h });
    if (b.y + b.h > maxRow) maxRow = b.y + b.h;
  }
  return { rects, maxRow };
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
      outBlocks[id] = clampBlockRect({
        ...db,
        ...rb,
        id,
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
