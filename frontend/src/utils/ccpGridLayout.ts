import { CcpBlockConfig, CcpBlockId, CcpWorkspaceConfig, CcpWorkspacePresetId } from '../types/portal';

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
  scope: 'ALL' | 'GLOBAL' | 'CENTER';
  description: string;
  columns: CcpOptionMeta[];
  rowFilters: { value: string; label: string }[];
  sortOptions: { value: string; label: string }[];
}

export const CCP_BLOCK_ORDER: CcpBlockId[] = ['kpi', 'centers', 'queues', 'agents', 'calls', 'sla'];

export const CCP_BLOCK_META: Record<CcpBlockId, CcpBlockMetaDef> = {
  kpi: {
    id: 'kpi',
    title: '핵심 실시간 KPI',
    shortTitle: '핵심 KPI',
    scope: 'ALL',
    description: '현재 대기호, 최장대기, 로그인/대기, 통화/후처리/이석, 금일 콜, SLA 요약 카드',
    columns: [
      { key: 'waiting', label: '현재 대기호', defaultVisible: true },
      { key: 'maxWait', label: '최장 대기시간', defaultVisible: true },
      { key: 'agentsOnline', label: '로그인 / 대기', defaultVisible: true },
      { key: 'agentsBreakdown', label: '통화 / 후처리 / 이석', defaultVisible: true },
      { key: 'callsToday', label: '인입 / 응답 / 포기', defaultVisible: true },
      { key: 'sla', label: '서비스 레벨 (SLA)', defaultVisible: true },
    ],
    rowFilters: [],
    sortOptions: [],
  },
  centers: {
    id: 'centers',
    title: '전 고객사 실시간 현황',
    shortTitle: '센터 종합',
    scope: 'GLOBAL',
    description: '전체 센터별 대기·인원·콜·SLA 현황판 (전체 센터 선택 시 표시)',
    columns: [
      { key: 'customerName', label: '센터명', defaultVisible: true },
      { key: 'primaryAgentGroup', label: '대표 그룹', defaultVisible: true },
      { key: 'loggedInAgents', label: '로그인', defaultVisible: true },
      { key: 'waitAgents', label: '대기(상담사)', defaultVisible: true },
      { key: 'onCallAgents', label: '통화', defaultVisible: true },
      { key: 'acwAgents', label: '후처리', defaultVisible: true },
      { key: 'notReadyAgents', label: '총이석', defaultVisible: true },
      { key: 'reasonDetail', label: '사유별 (휴/식/교/회/프)', defaultVisible: true },
      { key: 'waitingCalls', label: '대기호', defaultVisible: true },
      { key: 'maxWait', label: '최장대기', defaultVisible: true },
      { key: 'enteredCalls', label: '인입', defaultVisible: true },
      { key: 'answeredCalls', label: '응답', defaultVisible: true },
      { key: 'abandonedCalls', label: '포기', defaultVisible: true },
      { key: 'answerRate', label: '응답률(%)', defaultVisible: true },
      { key: 'sla', label: 'SLA(%)', defaultVisible: true },
    ],
    rowFilters: [
      { value: 'ALL', label: '전체 센터' },
      { value: 'LOGGED_IN', label: '로그인 상담사 있는 센터만' },
      { value: 'TRAFFIC', label: '활성 트래픽/대기호 센터만' },
      { value: 'ALERT', label: '경보 발생 센터만' },
      { value: 'FAVORITES', label: '내 관심 센터만' },
    ],
    sortOptions: [
      { value: 'nameAsc', label: '센터명 순' },
      { value: 'waitingDesc', label: '대기호 많은 순' },
      { value: 'loggedInDesc', label: '로그인 인원 많은 순' },
      { value: 'slaAsc', label: 'SLA 낮은 순' },
    ],
  },
  queues: {
    id: 'queues',
    title: '큐 / RSI / VQueue 실시간 대기 현황',
    shortTitle: '큐 · RSI/VQ',
    scope: 'CENTER',
    description: '센터 소속 RoutePoint(RSI) 및 VQueue 실시간 대기호, 최장대기, 응답/포기, SLA',
    columns: [
      { key: 'objectType', label: '구분 (RSI/VQ)', defaultVisible: true },
      { key: 'objectId', label: '오브젝트 ID', defaultVisible: false },
      { key: 'label', label: '오브젝트 (설명)', defaultVisible: true },
      { key: 'waitingCalls', label: '대기호', defaultVisible: true },
      { key: 'maxWait', label: '최장대기', defaultVisible: true },
      { key: 'enteredCalls', label: '인입', defaultVisible: true },
      { key: 'answeredCalls', label: '응답', defaultVisible: true },
      { key: 'abandonedCalls', label: '포기', defaultVisible: true },
      { key: 'answerRate', label: '응답률(%)', defaultVisible: false },
      { key: 'sla', label: 'SLA(%)', defaultVisible: true },
    ],
    rowFilters: [
      { value: 'ALL', label: '전체 큐' },
      { value: 'ACTIVE_ONLY', label: '대기·인입 있는 큐만' },
      { value: 'RSI_ONLY', label: 'RSI (RoutePoint)만' },
      { value: 'VQ_ONLY', label: 'VQueue만' },
    ],
    sortOptions: [
      { value: 'waitingDesc', label: '대기호 많은 순' },
      { value: 'enteredDesc', label: '인입 많은 순' },
      { value: 'nameAsc', label: '명칭 순' },
    ],
  },
  agents: {
    id: 'agents',
    title: '상담원 실시간 상태 (Tier 2)',
    shortTitle: '상담원 상태',
    scope: 'CENTER',
    description: '개별 상담사 실시간 상태·이석사유·지속시간 모니터링 (기본: 로그인만)',
    columns: [
      { key: 'statusBar', label: '상단 상태별 요약 배지', defaultVisible: true },
      { key: 'employeeId', label: '사번 / ID', defaultVisible: true },
      { key: 'name', label: '상담사 이름', defaultVisible: true },
      { key: 'loginId', label: 'Login-ID', defaultVisible: false },
      { key: 'placeDn', label: 'Place / 내선', defaultVisible: false },
      { key: 'groups', label: '소속 그룹', defaultVisible: false },
      { key: 'status', label: '상태 / 이석사유', defaultVisible: true },
      { key: 'duration', label: '지속시간', defaultVisible: true },
    ],
    rowFilters: [
      { value: 'ACTIVE', label: '로그인만 (전체 활성)' },
      { value: 'ALL', label: '전체 (로그아웃 포함)' },
      { value: 'WAIT', label: '대기만' },
      { value: 'CALL', label: '통화 중만' },
      { value: 'ACW', label: '후처리만' },
      { value: 'NR', label: '이석만' },
    ],
    sortOptions: [
      { value: 'statusPriority', label: '상태 우선순 (이석/통화/대기)' },
      { value: 'durationDesc', label: '지속시간 긴 순' },
      { value: 'nameAsc', label: '이름 가나다순' },
      { value: 'employeeIdAsc', label: '사번순' },
    ],
  },
  calls: {
    id: 'calls',
    title: '금일 인입 · 응대율 · 포기콜 · 처리시간',
    shortTitle: '금일 콜 · AHT',
    scope: 'CENTER',
    description: '센터 금일 인입, 응답률, 포기율, 평균처리시간(AHT) 및 그룹 통화시간',
    columns: [
      { key: 'entered', label: '금일 인입 (Entered)', defaultVisible: true },
      { key: 'answered', label: '응답 / 응대율', defaultVisible: true },
      { key: 'abandoned', label: '포기 / 포기율', defaultVisible: true },
      { key: 'aht', label: '평균처리시간 (AHT)', defaultVisible: true },
      { key: 'detailFooter', label: 'IB/OB 수 · 통화/후처리/로그인 시간', defaultVisible: true },
    ],
    rowFilters: [],
    sortOptions: [],
  },
  sla: {
    id: 'sla',
    title: '서비스 레벨 (SLA) & 실시간 임계치 경보',
    shortTitle: 'SLA · 경보',
    scope: 'CENTER',
    description: '목표 SLA 게이지 및 개인 설정 임계치(대기호·최장대기·SLA) 경보 표시',
    columns: [
      { key: 'slaGauge', label: 'SLA 달성률 & 게이지 바', defaultVisible: true },
      { key: 'alertWaiting', label: '대기호 임계치 상태', defaultVisible: true },
      { key: 'alertWaitTime', label: '최장 대기시간 상태', defaultVisible: true },
      { key: 'alertSla', label: '목표 SLA 미달 상태', defaultVisible: true },
    ],
    rowFilters: [],
    sortOptions: [],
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
    compactMode: false,
    layoutLocked: false,
    blocks: {
      kpi: {
        id: 'kpi',
        visible: true,
        x: 0,
        y: 0,
        w: 12,
        h: 2,
        columns: defaultColumnsFor('kpi'),
        rowFilter: 'ALL',
        sortBy: 'default',
        sortDir: 'asc',
      },
      centers: {
        id: 'centers',
        visible: true,
        x: 0,
        y: 2,
        w: 12,
        h: 9,
        columns: defaultColumnsFor('centers'),
        rowFilter: 'ALL',
        sortBy: 'nameAsc',
        sortDir: 'asc',
      },
      queues: {
        id: 'queues',
        visible: true,
        x: 0,
        y: 2,
        w: 6,
        h: 5,
        columns: defaultColumnsFor('queues'),
        rowFilter: 'ALL',
        sortBy: 'waitingDesc',
        sortDir: 'desc',
      },
      agents: {
        id: 'agents',
        visible: true,
        x: 6,
        y: 2,
        w: 6,
        h: 5,
        columns: defaultColumnsFor('agents'),
        rowFilter: 'ACTIVE',
        sortBy: 'statusPriority',
        sortDir: 'asc',
      },
      calls: {
        id: 'calls',
        visible: true,
        x: 0,
        y: 7,
        w: 6,
        h: 4,
        columns: defaultColumnsFor('calls'),
        rowFilter: 'ALL',
        sortBy: 'default',
        sortDir: 'asc',
      },
      sla: {
        id: 'sla',
        visible: true,
        x: 6,
        y: 7,
        w: 6,
        h: 4,
        columns: defaultColumnsFor('sla'),
        rowFilter: 'ALL',
        sortBy: 'default',
        sortDir: 'asc',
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

  // Re-compact non-priority items gently while keeping priority block's requested row when possible
  if (!priorityId) {
    return compactVertical(placed);
  }
  const byId = new Map<string, T>();
  const prioBlock = placed.find((b) => b.id === priorityId);
  const prioY = prioBlock?.y ?? 0;
  for (const b of placed) byId.set(b.id, b);

  // Pull items above or around without letting items overlap
  const compacted = compactVertical(placed);
  const movedPrio = compacted.find((b) => b.id === priorityId);
  // Keep priority block where user dropped it if only pushed down cleanly, unless compact pulled empty air above it
  if (movedPrio && movedPrio.y <= prioY) {
    return compacted;
  }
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

  // Intuitive swap if dropped cleanly over a single block that fits inside oldRect without touching others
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
      const resolved = resolveCollisions(
        activeIds.map((id) => next[id]),
        moveId
      );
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
  const maxW = CCP_GRID_COLS - target.x;
  const clampedW = clampNum(newW, CCP_MIN_W, maxW);
  const clampedH = clampNum(newH, CCP_MIN_H, CCP_MAX_H);

  const nextActive = activeIds.map((id) =>
    id === resizeId ? { ...blocks[id], w: clampedW, h: clampedH } : blocks[id]
  );
  const resolved = resolveCollisions(nextActive, resizeId);
  const out = { ...blocks };
  for (const r of resolved) out[r.id] = r;
  return out;
}

export function getApplicableBlockIds(
  blocks: Record<CcpBlockId, CcpBlockConfig>,
  hasSelectedCenter: boolean
): CcpBlockId[] {
  return CCP_BLOCK_ORDER.filter((id) => {
    const cfg = blocks[id];
    if (!cfg?.visible) return false;
    const scope = CCP_BLOCK_META[id].scope;
    if (scope === 'ALL') return true;
    if (scope === 'GLOBAL') return !hasSelectedCenter;
    return hasSelectedCenter;
  });
}

export function computeVisualLayout(
  blocks: Record<CcpBlockId, CcpBlockConfig>,
  activeIds: CcpBlockId[]
): { rects: Map<CcpBlockId, { x: number; y: number; w: number; h: number }>; maxRow: number } {
  const activeList = activeIds.map((id) => blocks[id]);
  const compacted = compactVertical(resolveCollisions(activeList));
  const rects = new Map<CcpBlockId, { x: number; y: number; w: number; h: number }>();
  let maxRow = 4;
  for (const b of compacted) {
    rects.set(b.id, { x: b.x, y: b.y, w: b.w, h: b.h });
    if (b.y + b.h > maxRow) maxRow = b.y + b.h;
  }
  return { rects, maxRow };
}

export function applyWorkspacePreset(
  presetId: CcpWorkspacePresetId,
  current: CcpWorkspaceConfig
): CcpWorkspaceConfig {
  const nextBlocks = { ...current.blocks };
  const setPos = (id: CcpBlockId, visible: boolean, x: number, y: number, w: number, h: number) => {
    nextBlocks[id] = clampBlockRect({
      ...nextBlocks[id],
      visible,
      x,
      y,
      w,
      h,
    });
  };

  if (presetId === 'standard-2x2') {
    setPos('kpi', true, 0, 0, 12, 2);
    setPos('centers', true, 0, 2, 12, 9);
    setPos('queues', true, 0, 2, 6, 5);
    setPos('agents', true, 6, 2, 6, 5);
    setPos('calls', true, 0, 7, 6, 4);
    setPos('sla', true, 6, 7, 6, 4);
    return { ...current, compactMode: false, fillWindow: true, blocks: nextBlocks };
  }

  if (presetId === 'agents-focus') {
    setPos('kpi', true, 0, 0, 12, 2);
    setPos('centers', true, 0, 2, 12, 9);
    setPos('agents', true, 0, 2, 7, 9);
    setPos('queues', true, 7, 2, 5, 5);
    setPos('sla', true, 7, 7, 5, 4);
    setPos('calls', false, 0, 11, 6, 4);
    return { ...current, compactMode: false, fillWindow: true, blocks: nextBlocks };
  }

  if (presetId === 'widget-agents-only') {
    setPos('kpi', false, 0, 0, 12, 2);
    setPos('centers', true, 0, 0, 12, 10);
    setPos('queues', false, 0, 0, 12, 4);
    setPos('calls', false, 0, 6, 6, 4);
    setPos('sla', false, 6, 6, 6, 4);
    nextBlocks.agents = clampBlockRect({
      ...nextBlocks.agents,
      visible: true,
      x: 0,
      y: 0,
      w: 12,
      h: 10,
      rowFilter: 'ACTIVE',
    });
    return { ...current, compactMode: true, fillWindow: true, blocks: nextBlocks };
  }

  // widget-slim-stack
  setPos('kpi', true, 0, 0, 12, 2);
  setPos('centers', true, 0, 2, 12, 8);
  setPos('queues', true, 0, 2, 12, 4);
  setPos('agents', true, 0, 6, 12, 6);
  setPos('calls', false, 0, 12, 12, 3);
  setPos('sla', false, 0, 15, 12, 3);
  return { ...current, compactMode: true, fillWindow: true, blocks: nextBlocks };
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
        columns: {
          ...db.columns,
          ...(rb.columns && typeof rb.columns === 'object' ? rb.columns : {}),
        },
        fontSizePx:
          typeof rb.fontSizePx === 'number' && Number.isFinite(rb.fontSizePx)
            ? clampNum(rb.fontSizePx, 9, 24)
            : undefined,
      });
    }
  }

  return {
    fontSizePx: typeof raw.fontSizePx === 'number' ? clampNum(raw.fontSizePx, 9, 22) : def.fontSizePx,
    fillWindow: typeof raw.fillWindow === 'boolean' ? raw.fillWindow : def.fillWindow,
    compactMode: typeof raw.compactMode === 'boolean' ? raw.compactMode : def.compactMode,
    layoutLocked: typeof raw.layoutLocked === 'boolean' ? raw.layoutLocked : def.layoutLocked,
    blocks: outBlocks,
  };
}
