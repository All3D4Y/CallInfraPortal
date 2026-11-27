import { NavTabId } from '../types/portal';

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
  ccpWidgets: {
    queues: boolean;
    agents: boolean;
    calls: boolean;
    sla: boolean;
  };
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

export function mergeUserPrefs(raw?: Partial<UserPreferences> | Record<string, unknown> | null): UserPreferences {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_PREFS, ccpWidgets: { ...DEFAULT_PREFS.ccpWidgets } };
  }
  const obj = raw as Partial<UserPreferences>;
  return {
    ...DEFAULT_PREFS,
    ...obj,
    favoriteCustomers: Array.isArray(obj.favoriteCustomers) ? obj.favoriteCustomers : [...DEFAULT_PREFS.favoriteCustomers],
    ccpWidgets: {
      ...DEFAULT_PREFS.ccpWidgets,
      ...(obj.ccpWidgets && typeof obj.ccpWidgets === 'object' ? obj.ccpWidgets : {}),
    },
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
