import { CcpWorkspaceConfig, NavTabId } from '../types/portal';
import { createDefaultCcpWorkspace, mergeCcpWorkspace } from './ccpGridLayout';

export type DashboardWidgetId =
  | 'kpi-overview'
  | 'quick-actions'
  | 'recent-audits'
  | 'ccp-global'
  | 'favorite-centers'
  | 'ccp-center'
  | 'dialplan-status'
  | 'unused-resources';

export interface DashboardWidgetPref {
  id: DashboardWidgetId;
  visible: boolean;
  span: 'half' | 'full';
}

export interface UserPreferences {
  startPage: NavTabId;
  sidebarCollapsed: boolean;
  favoriteCustomers: string[];
  auditSkipTestFolders: boolean;
  auditCheckDnPlace: boolean;
  auditCheckLoginAcd: boolean;
  auditOnlyFavorites: boolean;
  emptyEntityMin: string;
  emptyEntityMax: string;
  empty6xxMin: string;
  empty6xxMax: string;
  emptyRecDbEnabled: boolean;
  emptyApDbEnabled: boolean;
  recDbProfile: string;
  apDbProfile: string;
  ccpLayoutPreset: 'grid-2x2' | 'stack-1' | 'dense-3';
  ccpSelectedCustomer: string;
  ccpWarnWaiting: number;
  ccpWarnWaitSec: number;
  ccpWarnSla: number;
  ccpShowCharts: boolean;
  ccpWidgets: {
    queues: boolean;
    agents: boolean;
    calls: boolean;
    sla: boolean;
  };
  ccpMiniMetrics: {
    waiting: boolean;
    maxWait: boolean;
    waitAgents: boolean;
    onCallAgents: boolean;
    answered: boolean;
    sla: boolean;
  };
  ccpWorkspace: CcpWorkspaceConfig;
  dashboardWidgets?: DashboardWidgetPref[];
}

export const DEFAULT_PREFS: UserPreferences = {
  startPage: 'dashboard',
  sidebarCollapsed: false,
  favoriteCustomers: [],
  auditSkipTestFolders: true,
  auditCheckDnPlace: true,
  auditCheckLoginAcd: true,
  auditOnlyFavorites: false,
  emptyEntityMin: '10',
  emptyEntityMax: '150',
  empty6xxMin: '600',
  empty6xxMax: '699',
  emptyRecDbEnabled: false,
  emptyApDbEnabled: false,
  recDbProfile: '',
  apDbProfile: '',
  ccpLayoutPreset: 'grid-2x2',
  ccpSelectedCustomer: '',
  ccpWarnWaiting: 3,
  ccpWarnWaitSec: 30,
  ccpWarnSla: 85,
  ccpShowCharts: true,
  ccpWidgets: {
    queues: true,
    agents: true,
    calls: true,
    sla: true,
  },
  ccpMiniMetrics: {
    waiting: true,
    maxWait: true,
    waitAgents: true,
    onCallAgents: true,
    answered: true,
    sla: true,
  },
  ccpWorkspace: createDefaultCcpWorkspace(),
};

function keyFor(username?: string): string {
  const u = (username || 'default').trim().toLowerCase();
  return `call_infra_user_prefs_${u}`;
}

export function mergeUserPrefs(raw?: Partial<UserPreferences> | Record<string, unknown> | null): UserPreferences {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_PREFS,
      ccpWidgets: { ...DEFAULT_PREFS.ccpWidgets },
      ccpMiniMetrics: { ...DEFAULT_PREFS.ccpMiniMetrics },
      ccpWorkspace: createDefaultCcpWorkspace(),
    };
  }
  const obj = raw as Omit<Partial<UserPreferences>, 'startPage'> & { startPage?: string };
  const normalizedStartPage: NavTabId =
    obj.startPage === 'agent-groups'
      ? 'person'
      : ((obj.startPage as NavTabId) || DEFAULT_PREFS.startPage);
  const legacyWidgets =
    obj.ccpWidgets && typeof obj.ccpWidgets === 'object' ? obj.ccpWidgets : DEFAULT_PREFS.ccpWidgets;
  return {
    ...DEFAULT_PREFS,
    ...obj,
    startPage: normalizedStartPage,
    favoriteCustomers: Array.isArray(obj.favoriteCustomers) ? obj.favoriteCustomers : [...DEFAULT_PREFS.favoriteCustomers],
    ccpWidgets: {
      ...DEFAULT_PREFS.ccpWidgets,
      ...legacyWidgets,
    },
    ccpMiniMetrics: {
      ...DEFAULT_PREFS.ccpMiniMetrics,
      ...(obj.ccpMiniMetrics && typeof obj.ccpMiniMetrics === 'object' ? obj.ccpMiniMetrics : {}),
    },
    ccpWorkspace: mergeCcpWorkspace(obj.ccpWorkspace, obj.ccpWidgets),
  };
}

export function loadUserPrefs(username?: string): UserPreferences {
  try {
    const raw = localStorage.getItem(keyFor(username));
    if (!raw) return mergeUserPrefs(null);
    return mergeUserPrefs(JSON.parse(raw));
  } catch {
    return mergeUserPrefs(null);
  }
}

export function saveUserPrefs(username: string | undefined, prefs: UserPreferences) {
  localStorage.setItem(keyFor(username), JSON.stringify(prefs));
}
