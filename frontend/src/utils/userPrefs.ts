import { NavTabId } from '../types/portal';

export interface UserPreferences {
  startPage: NavTabId;
  sidebarCollapsed: boolean;
  favoriteCustomers: string[];
  auditSkipTestFolders: boolean;
  auditCheckDnPlace: boolean;
  auditCheckLoginAcd: boolean;
  emptyEntityMin: string;
  emptyEntityMax: string;
  empty6xxMin: string;
  empty6xxMax: string;
  ccpLayoutPreset: 'grid-2x2' | 'stack-1' | 'dense-3';
  ccpWidgets: {
    queues: boolean;
    agents: boolean;
    calls: boolean;
    sla: boolean;
  };
}

const DEFAULT_PREFS: UserPreferences = {
  startPage: 'dashboard',
  sidebarCollapsed: false,
  favoriteCustomers: [],
  auditSkipTestFolders: true,
  auditCheckDnPlace: true,
  auditCheckLoginAcd: true,
  emptyEntityMin: '10',
  emptyEntityMax: '150',
  empty6xxMin: '600',
  empty6xxMax: '699',
  ccpLayoutPreset: 'grid-2x2',
  ccpWidgets: {
    queues: true,
    agents: true,
    calls: true,
    sla: true,
  },
};

function keyFor(username?: string): string {
  const u = (username || 'default').trim().toLowerCase();
  return `call_infra_user_prefs_${u}`;
}

export function loadUserPrefs(username?: string): UserPreferences {
  try {
    const raw = localStorage.getItem(keyFor(username));
    if (!raw) return { ...DEFAULT_PREFS, ccpWidgets: { ...DEFAULT_PREFS.ccpWidgets } };
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_PREFS,
      ...parsed,
      ccpWidgets: { ...DEFAULT_PREFS.ccpWidgets, ...(parsed.ccpWidgets || {}) },
    };
  } catch {
    return { ...DEFAULT_PREFS, ccpWidgets: { ...DEFAULT_PREFS.ccpWidgets } };
  }
}

export function saveUserPrefs(username: string | undefined, prefs: UserPreferences) {
  localStorage.setItem(keyFor(username), JSON.stringify(prefs));
}
