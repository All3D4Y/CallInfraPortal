import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { api, getStoredToken, setStoredToken, setUnauthorizedHandler } from '../api/client';
import { SessionPolicyDto, UserInfo } from '../types/portal';
import { formatMinutesKorean, SessionTimeoutModal } from '../components/modals/SessionTimeoutModal';

const TOKEN_KEY = 'call_infra_jwt_token';
const LAST_ACTIVITY_KEY = 'call_infra_last_activity_ts';
const LAST_KEEPALIVE_KEY = 'call_infra_last_keepalive_ts';
const SESSION_POLICY_KEY = 'call_infra_session_policy';
const CCP_EXEMPT_TABS_KEY = 'call_infra_ccp_exempt_tabs';
const LOGOUT_NOTICE_KEY = 'call_infra_logout_notice';

const CCP_HEARTBEAT_TTL_MS = 25_000;
const ACTIVITY_STORAGE_THROTTLE_MS = 10_000;
const POLICY_POLL_INTERVAL_MS = 60_000;

const DEFAULT_SESSION_POLICY: SessionPolicyDto = {
  autoLogoutEnabled: true,
  idleTimeoutMinutes: 60,
  warningSeconds: 60,
  ccpExempt: true,
  updatedBy: '',
  updatedAt: '',
};

export interface PendingPasswordSetup {
  username: string;
  displayName: string;
  role: string;
  setupToken: string;
}

interface AuthContextValue {
  user: UserInfo | null;
  loading: boolean;
  pendingPasswordSetup: PendingPasswordSetup | null;
  sessionPolicy: SessionPolicyDto;
  logoutNotice: string | null;
  clearLogoutNotice: () => void;
  consumeLogoutNotice: () => void;
  setCcpExemptSource: (source: string, active: boolean) => void;
  updateSessionPolicyLocal: (next: SessionPolicyDto) => void;
  checkUsername: (username: string) => Promise<{ next: 'password' | 'setup'; username: string; displayName: string; role: string }>;
  login: (username: string, password: string) => Promise<void>;
  completePasswordSetup: (newPassword: string) => Promise<void>;
  cancelPasswordSetup: () => void;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  loading: true,
  pendingPasswordSetup: null,
  sessionPolicy: DEFAULT_SESSION_POLICY,
  logoutNotice: null,
  clearLogoutNotice: () => {},
  consumeLogoutNotice: () => {},
  setCcpExemptSource: () => {},
  updateSessionPolicyLocal: () => {},
  checkUsername: async () => ({ next: 'password', username: '', displayName: '', role: '' }),
  login: async () => {},
  completePasswordSetup: async () => {},
  cancelPasswordSetup: () => {},
  logout: async () => {},
  refreshUser: async () => {},
});

function parseJwtExpMs(token: string | null): number | null {
  if (!token) return null;
  try {
    const parts = token.split('.');
    if (parts.length < 2) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const json = atob(padded);
    const payload = JSON.parse(json) as { exp?: number };
    return typeof payload.exp === 'number' && Number.isFinite(payload.exp)
      ? payload.exp * 1000
      : null;
  } catch {
    return null;
  }
}

function readStoredTs(key: string): number {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return 0;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

function writeStoredTs(key: string, ts: number) {
  try {
    localStorage.setItem(key, String(ts));
  } catch {
    // ignore storage errors
  }
}

function normalizePolicy(raw?: Partial<SessionPolicyDto> | null): SessionPolicyDto {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_SESSION_POLICY };
  const idle =
    typeof raw.idleTimeoutMinutes === 'number' && Number.isFinite(raw.idleTimeoutMinutes)
      ? Math.max(5, Math.min(1440, Math.round(raw.idleTimeoutMinutes)))
      : DEFAULT_SESSION_POLICY.idleTimeoutMinutes;
  const maxWarn = Math.max(15, Math.min(300, idle * 60 - 30));
  const warn =
    typeof raw.warningSeconds === 'number' && Number.isFinite(raw.warningSeconds)
      ? Math.max(15, Math.min(maxWarn, Math.round(raw.warningSeconds)))
      : Math.min(DEFAULT_SESSION_POLICY.warningSeconds, maxWarn);
  return {
    autoLogoutEnabled:
      typeof raw.autoLogoutEnabled === 'boolean'
        ? raw.autoLogoutEnabled
        : DEFAULT_SESSION_POLICY.autoLogoutEnabled,
    idleTimeoutMinutes: idle,
    warningSeconds: warn,
    ccpExempt: true,
    updatedBy: typeof raw.updatedBy === 'string' ? raw.updatedBy : '',
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
  };
}

function readCachedPolicy(): SessionPolicyDto {
  try {
    const raw = localStorage.getItem(SESSION_POLICY_KEY);
    if (!raw) return { ...DEFAULT_SESSION_POLICY };
    return normalizePolicy(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_SESSION_POLICY };
  }
}

function writeCachedPolicy(policy: SessionPolicyDto) {
  try {
    localStorage.setItem(SESSION_POLICY_KEY, JSON.stringify(policy));
  } catch {
    // ignore
  }
}

function readCcpTabsMap(): Record<string, number> {
  try {
    const raw = localStorage.getItem(CCP_EXEMPT_TABS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as Record<string, number>;
  } catch {
    return {};
  }
}

function writeCcpTabsMap(map: Record<string, number>) {
  try {
    const keys = Object.keys(map);
    if (keys.length === 0) {
      localStorage.removeItem(CCP_EXEMPT_TABS_KEY);
    } else {
      localStorage.setItem(CCP_EXEMPT_TABS_KEY, JSON.stringify(map));
    }
  } catch {
    // ignore
  }
}

function readRecentLogoutNotice(): string | null {
  try {
    const raw = localStorage.getItem(LOGOUT_NOTICE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { message?: string; at?: number };
    if (parsed?.message && typeof parsed.at === 'number' && Date.now() - parsed.at < 30_000) {
      return parsed.message;
    }
  } catch {
    // ignore
  }
  return null;
}

function writeLogoutNotice(message: string | null) {
  try {
    if (message) {
      localStorage.setItem(LOGOUT_NOTICE_KEY, JSON.stringify({ message, at: Date.now() }));
    } else {
      localStorage.removeItem(LOGOUT_NOTICE_KEY);
    }
  } catch {
    // ignore
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserInfo | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [pendingPasswordSetup, setPendingPasswordSetup] = useState<PendingPasswordSetup | null>(null);
  const [sessionPolicy, setSessionPolicy] = useState<SessionPolicyDto>(() => readCachedPolicy());
  const [logoutNotice, setLogoutNotice] = useState<string | null>(null);
  const [warningRemainingSec, setWarningRemainingSec] = useState<number | null>(null);
  const [extendingSession, setExtendingSession] = useState<boolean>(false);

  const tabIdRef = useRef<string>(`tab_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
  const loggedInRef = useRef<boolean>(false);
  const sessionPolicyRef = useRef<SessionPolicyDto>(sessionPolicy);
  const warningOpenRef = useRef<boolean>(false);
  const ccpSourcesRef = useRef<Set<string>>(new Set());
  const lastActivityRef = useRef<number>(Date.now());
  const lastActivityWriteRef = useRef<number>(0);
  const lastKeepaliveRef = useRef<number>(Date.now());
  const tokenExpiresAtRef = useRef<number | null>(parseJwtExpMs(getStoredToken()));
  const keepaliveInFlightRef = useRef<boolean>(false);
  const autoLogoutInFlightRef = useRef<boolean>(false);
  const lastPolicyFetchRef = useRef<number>(0);

  loggedInRef.current = Boolean(user);
  sessionPolicyRef.current = sessionPolicy;
  warningOpenRef.current = warningRemainingSec !== null;

  const applyPolicy = useCallback((nextRaw?: Partial<SessionPolicyDto> | null) => {
    const normalized = normalizePolicy(nextRaw);
    sessionPolicyRef.current = normalized;
    setSessionPolicy(normalized);
    writeCachedPolicy(normalized);
    return normalized;
  }, []);

  const syncCcpHeartbeat = useCallback((active: boolean) => {
    const now = Date.now();
    const map = readCcpTabsMap();
    for (const [k, ts] of Object.entries(map)) {
      if (typeof ts !== 'number' || now - ts > 60_000) {
        delete map[k];
      }
    }
    if (active) {
      map[tabIdRef.current] = now;
    } else {
      delete map[tabIdRef.current];
    }
    writeCcpTabsMap(map);
  }, []);

  const hasAnyActiveCcpTab = useCallback((now: number): boolean => {
    if (ccpSourcesRef.current.size > 0) return true;
    const map = readCcpTabsMap();
    for (const ts of Object.values(map)) {
      if (typeof ts === 'number' && now - ts < CCP_HEARTBEAT_TTL_MS) {
        return true;
      }
    }
    return false;
  }, []);

  const setCcpExemptSource = useCallback(
    (source: string, active: boolean) => {
      const prevSize = ccpSourcesRef.current.size;
      if (active) {
        ccpSourcesRef.current.add(source);
      } else {
        ccpSourcesRef.current.delete(source);
      }
      const nextSize = ccpSourcesRef.current.size;
      if (nextSize > 0) {
        syncCcpHeartbeat(true);
        if (warningOpenRef.current) {
          setWarningRemainingSec(null);
        }
      } else if (prevSize > 0) {
        syncCcpHeartbeat(false);
        const now = Date.now();
        lastActivityRef.current = now;
        lastActivityWriteRef.current = now;
        writeStoredTs(LAST_ACTIVITY_KEY, now);
      }
    },
    [syncCcpHeartbeat]
  );

  const clearLogoutNotice = useCallback(() => {
    setLogoutNotice(null);
    writeLogoutNotice(null);
  }, []);

  // Clears React state only so sibling tabs can still read the recent localStorage notice on storage sync
  const consumeLogoutNotice = useCallback(() => {
    setLogoutNotice(null);
  }, []);

  const performKeepalive = useCallback(async (): Promise<boolean> => {
    if (!loggedInRef.current || keepaliveInFlightRef.current || autoLogoutInFlightRef.current) {
      return false;
    }
    if (!getStoredToken()) return false;
    keepaliveInFlightRef.current = true;
    try {
      const resp = await api.keepaliveSession();
      if (resp?.token) {
        setStoredToken(resp.token);
        const expMs = resp.tokenExpiresAt || parseJwtExpMs(resp.token);
        tokenExpiresAtRef.current = expMs;
        const now = Date.now();
        lastKeepaliveRef.current = now;
        writeStoredTs(LAST_KEEPALIVE_KEY, now);
      }
      if (resp?.policy) {
        applyPolicy(resp.policy);
      }
      return true;
    } catch {
      return false;
    } finally {
      keepaliveInFlightRef.current = false;
    }
  }, [applyPolicy]);

  const updateSessionPolicyLocal = useCallback(
    (next: SessionPolicyDto) => {
      applyPolicy(next);
      // Immediately align current JWT TTL with the updated policy
      void performKeepalive();
    },
    [applyPolicy, performKeepalive]
  );

  const performAutoLogout = useCallback(
    async (idleMinutes: number) => {
      if (autoLogoutInFlightRef.current) return;
      autoLogoutInFlightRef.current = true;
      const notice = `${formatMinutesKorean(idleMinutes)} 동안 활동이 없어 자동 로그아웃되었습니다.`;
      writeLogoutNotice(notice);
      syncCcpHeartbeat(false);
      setWarningRemainingSec(null);
      try {
        await api.logout('IDLE_TIMEOUT', idleMinutes);
      } catch {
        // ignore network/401 errors on idle logout
      }
      setPendingPasswordSetup(null);
      setStoredToken(null);
      tokenExpiresAtRef.current = null;
      setLogoutNotice(notice);
      setUser(null);
      autoLogoutInFlightRef.current = false;
    },
    [syncCcpHeartbeat]
  );

  const handleUnauthorized = useCallback(
    (serverReason?: string) => {
      const wasLoggedIn = loggedInRef.current;
      syncCcpHeartbeat(false);
      setWarningRemainingSec(null);
      setPendingPasswordSetup(null);
      tokenExpiresAtRef.current = null;
      setUser(null);
      if (wasLoggedIn && !autoLogoutInFlightRef.current) {
        if (serverReason && serverReason.includes('관리자에 의해')) {
          writeLogoutNotice(serverReason);
          setLogoutNotice(serverReason);
        } else {
          const recent = readRecentLogoutNotice();
          const notice = recent || '세션이 만료되어 자동 로그아웃되었습니다.';
          setLogoutNotice(notice);
        }
      }
    },
    [syncCcpHeartbeat]
  );

  useEffect(() => {
    setUnauthorizedHandler(handleUnauthorized);
    return () => setUnauthorizedHandler(null);
  }, [handleUnauthorized]);

  const refreshUser = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const [info, policyResp] = await Promise.all([
        api.me(),
        api.getSessionPolicy().catch(() => null),
      ]);
      const policy = policyResp ? applyPolicy(policyResp) : sessionPolicyRef.current;
      lastPolicyFetchRef.current = Date.now();
      tokenExpiresAtRef.current = parseJwtExpMs(token);

      const now = Date.now();
      const storedActivity = readStoredTs(LAST_ACTIVITY_KEY);
      if (
        policy.autoLogoutEnabled &&
        storedActivity > 0 &&
        now - storedActivity >= policy.idleTimeoutMinutes * 60_000 &&
        !hasAnyActiveCcpTab(now)
      ) {
        const notice = `${formatMinutesKorean(policy.idleTimeoutMinutes)} 동안 활동이 없어 자동 로그아웃되었습니다.`;
        writeLogoutNotice(notice);
        try {
          await api.logout('IDLE_TIMEOUT', policy.idleTimeoutMinutes);
        } catch {
          // ignore
        }
        setStoredToken(null);
        tokenExpiresAtRef.current = null;
        setLogoutNotice(notice);
        setUser(null);
        return;
      }

      const effectiveActivity = storedActivity > 0 ? storedActivity : now;
      lastActivityRef.current = effectiveActivity;
      if (storedActivity <= 0) {
        lastActivityWriteRef.current = now;
        writeStoredTs(LAST_ACTIVITY_KEY, now);
      }
      const storedKeepalive = readStoredTs(LAST_KEEPALIVE_KEY);
      lastKeepaliveRef.current = storedKeepalive > 0 ? storedKeepalive : now;
      setUser(info);
    } catch {
      setStoredToken(null);
      tokenExpiresAtRef.current = null;
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, [applyPolicy, hasAnyActiveCcpTab]);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  // Clean up CCP heartbeat entry when closing tab/window
  useEffect(() => {
    const cleanup = () => {
      if (ccpSourcesRef.current.size > 0) {
        syncCcpHeartbeat(false);
      }
    };
    window.addEventListener('beforeunload', cleanup);
    window.addEventListener('pagehide', cleanup);
    return () => {
      window.removeEventListener('beforeunload', cleanup);
      window.removeEventListener('pagehide', cleanup);
      cleanup();
    };
  }, [syncCcpHeartbeat]);

  // Multi-tab storage synchronization (logout, token renewal, activity, policy)
  useEffect(() => {
    const onStorage = (ev: StorageEvent) => {
      if (ev.key === TOKEN_KEY) {
        if (!ev.newValue) {
          const recent = readRecentLogoutNotice();
          syncCcpHeartbeat(false);
          setWarningRemainingSec(null);
          setPendingPasswordSetup(null);
          tokenExpiresAtRef.current = null;
          if (recent) setLogoutNotice(recent);
          setUser(null);
        } else {
          tokenExpiresAtRef.current = parseJwtExpMs(ev.newValue);
          lastKeepaliveRef.current = Date.now();
        }
      } else if (ev.key === LAST_ACTIVITY_KEY && ev.newValue) {
        const ts = Number(ev.newValue);
        if (Number.isFinite(ts) && ts > lastActivityRef.current) {
          lastActivityRef.current = ts;
          if (warningOpenRef.current && Date.now() - ts < 15_000) {
            setWarningRemainingSec(null);
          }
        }
      } else if (ev.key === LAST_KEEPALIVE_KEY && ev.newValue) {
        const ts = Number(ev.newValue);
        if (Number.isFinite(ts) && ts > lastKeepaliveRef.current) {
          lastKeepaliveRef.current = ts;
        }
      } else if (ev.key === SESSION_POLICY_KEY && ev.newValue) {
        try {
          applyPolicy(JSON.parse(ev.newValue));
        } catch {
          // ignore
        }
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [applyPolicy, syncCcpHeartbeat]);

  // Active user idle monitor, sliding keepalive, CCP heartbeat, and policy polling
  useEffect(() => {
    if (!user) {
      setWarningRemainingSec(null);
      return;
    }

    const recordUserActivity = () => {
      // Do not dismiss the warning modal on incidental pointer/wheel events; require explicit Extend
      if (warningOpenRef.current) return;
      const now = Date.now();
      lastActivityRef.current = now;
      if (now - lastActivityWriteRef.current >= ACTIVITY_STORAGE_THROTTLE_MS) {
        lastActivityWriteRef.current = now;
        writeStoredTs(LAST_ACTIVITY_KEY, now);
      }
    };

    const activityEvents: (keyof WindowEventMap)[] = [
      'pointerdown',
      'keydown',
      'wheel',
      'touchstart',
    ];
    activityEvents.forEach((evt) =>
      window.addEventListener(evt, recordUserActivity, { passive: true, capture: true })
    );

    const refreshPolicyIfStale = () => {
      const now = Date.now();
      if (now - lastPolicyFetchRef.current < 15_000) return;
      lastPolicyFetchRef.current = now;
      api
        .getSessionPolicy()
        .then((p) => {
          if (p) applyPolicy(p);
        })
        .catch(() => {});
    };

    const onVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        refreshPolicyIfStale();
      }
    };
    window.addEventListener('focus', onVisibilityOrFocus);
    document.addEventListener('visibilitychange', onVisibilityOrFocus);

    const ccpHeartbeatInterval = window.setInterval(() => {
      if (ccpSourcesRef.current.size > 0) {
        syncCcpHeartbeat(true);
      }
    }, 10_000);

    const policyPollInterval = window.setInterval(() => {
      refreshPolicyIfStale();
    }, POLICY_POLL_INTERVAL_MS);

    const tickInterval = window.setInterval(() => {
      if (!loggedInRef.current || autoLogoutInFlightRef.current) return;
      const now = Date.now();
      const policy = sessionPolicyRef.current;
      const exempt = hasAnyActiveCcpTab(now);

      const storedActivity = readStoredTs(LAST_ACTIVITY_KEY);
      if (storedActivity > lastActivityRef.current) {
        lastActivityRef.current = storedActivity;
      }
      const lastActivity = lastActivityRef.current;

      const storedKeepalive = readStoredTs(LAST_KEEPALIVE_KEY);
      if (storedKeepalive > lastKeepaliveRef.current) {
        lastKeepaliveRef.current = storedKeepalive;
      }
      const lastKeepalive = lastKeepaliveRef.current;

      const timeoutMs = policy.idleTimeoutMinutes * 60_000;
      const tokenExp = tokenExpiresAtRef.current ?? parseJwtExpMs(getStoredToken());
      const remainingTokenMs = tokenExp ? tokenExp - now : Number.POSITIVE_INFINITY;
      const refreshIntervalMs = policy.autoLogoutEnabled
        ? Math.min(10 * 60_000, Math.max(60_000, Math.floor(timeoutMs * 0.4)))
        : 4 * 3600_000;

      // Sliding JWT keepalive when CCP monitoring is active or user was actively interacting
      if (exempt) {
        if (
          now - lastKeepalive >= refreshIntervalMs ||
          remainingTokenMs <= Math.max(90_000, timeoutMs * 0.35)
        ) {
          void performKeepalive();
        }
      } else if (!warningOpenRef.current) {
        const recentlyActive = lastActivity > lastKeepalive && now - lastActivity < timeoutMs - 5_000;
        const needsShortenForPolicy =
          policy.autoLogoutEnabled &&
          tokenExp !== null &&
          tokenExp - now > timeoutMs + 5 * 60_000 &&
          now - lastActivity < timeoutMs - 5_000;
        if (
          needsShortenForPolicy ||
          (policy.autoLogoutEnabled &&
            recentlyActive &&
            (now - lastKeepalive >= refreshIntervalMs ||
              remainingTokenMs <= Math.max(90_000, timeoutMs * 0.35))) ||
          (!policy.autoLogoutEnabled &&
            lastActivity > lastKeepalive &&
            remainingTokenMs <= 2 * 3600_000)
        ) {
          void performKeepalive();
        }
      }

      if (!policy.autoLogoutEnabled || exempt) {
        if (warningOpenRef.current) {
          setWarningRemainingSec(null);
        }
        if (exempt) {
          lastActivityRef.current = now;
        }
        return;
      }

      const idleMs = now - lastActivity;
      const remainingMs = timeoutMs - idleMs;
      if (remainingMs <= 0) {
        void performAutoLogout(policy.idleTimeoutMinutes);
        return;
      }

      const warnMs = policy.warningSeconds * 1000;
      if (remainingMs <= warnMs) {
        setWarningRemainingSec(Math.max(1, Math.ceil(remainingMs / 1000)));
      } else if (warningOpenRef.current) {
        setWarningRemainingSec(null);
      }
    }, 1000);

    return () => {
      activityEvents.forEach((evt) =>
        window.removeEventListener(evt, recordUserActivity, { capture: true })
      );
      window.removeEventListener('focus', onVisibilityOrFocus);
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      window.clearInterval(ccpHeartbeatInterval);
      window.clearInterval(policyPollInterval);
      window.clearInterval(tickInterval);
    };
  }, [user, applyPolicy, hasAnyActiveCcpTab, performAutoLogout, performKeepalive, syncCcpHeartbeat]);

  const extendSession = useCallback(async () => {
    setExtendingSession(true);
    try {
      const now = Date.now();
      lastActivityRef.current = now;
      lastActivityWriteRef.current = now;
      writeStoredTs(LAST_ACTIVITY_KEY, now);
      await performKeepalive();
      setWarningRemainingSec(null);
    } finally {
      setExtendingSession(false);
    }
  }, [performKeepalive]);

  const checkUsername = async (username: string) => {
    const resp = await api.checkUsername(username);
    if (resp.requirePasswordSetup && resp.setupToken) {
      setPendingPasswordSetup({
        username: resp.username,
        displayName: resp.displayName,
        role: resp.role,
        setupToken: resp.setupToken,
      });
      return {
        next: 'setup' as const,
        username: resp.username,
        displayName: resp.displayName,
        role: resp.role,
      };
    }
    setPendingPasswordSetup(null);
    return {
      next: 'password' as const,
      username: resp.username,
      displayName: resp.displayName,
      role: resp.role,
    };
  };

  const finalizeAuthenticatedSession = (
    token: string,
    nextUser: UserInfo,
    expiresAt?: number | null,
    policy?: SessionPolicyDto | null
  ) => {
    const now = Date.now();
    setPendingPasswordSetup(null);
    clearLogoutNotice();
    setWarningRemainingSec(null);
    setStoredToken(token);
    tokenExpiresAtRef.current = expiresAt || parseJwtExpMs(token);
    lastActivityRef.current = now;
    lastActivityWriteRef.current = now;
    lastKeepaliveRef.current = now;
    writeStoredTs(LAST_ACTIVITY_KEY, now);
    writeStoredTs(LAST_KEEPALIVE_KEY, now);
    if (policy) {
      applyPolicy(policy);
      lastPolicyFetchRef.current = now;
    } else {
      api
        .getSessionPolicy()
        .then((p) => {
          if (p) applyPolicy(p);
        })
        .catch(() => {});
    }
    setUser(nextUser);
  };

  const login = async (username: string, password: string) => {
    const resp = await api.login(username, password);
    if (resp.requirePasswordSetup && resp.setupToken) {
      setPendingPasswordSetup({
        username: resp.user.username,
        displayName: resp.user.displayName,
        role: resp.user.role,
        setupToken: resp.setupToken,
      });
      return;
    }
    if (!resp.token) {
      throw new Error('인증 토큰을 발급받지 못했습니다.');
    }
    finalizeAuthenticatedSession(resp.token, resp.user, resp.tokenExpiresAt, resp.sessionPolicy);
  };

  const completePasswordSetup = async (newPassword: string) => {
    if (!pendingPasswordSetup) {
      throw new Error('비밀번호 설정 세션이 만료되었습니다. 다시 로그인해 주세요.');
    }
    const resp = await api.completeInitialPassword(pendingPasswordSetup.setupToken, newPassword);
    if (!resp.token) {
      throw new Error('인증 토큰을 발급받지 못했습니다.');
    }
    finalizeAuthenticatedSession(resp.token, resp.user, resp.tokenExpiresAt, resp.sessionPolicy);
  };

  const cancelPasswordSetup = () => {
    setPendingPasswordSetup(null);
  };

  const logout = async () => {
    clearLogoutNotice();
    syncCcpHeartbeat(false);
    setWarningRemainingSec(null);
    try {
      await api.logout();
    } catch {
      // ignore network failures on logout
    }
    setPendingPasswordSetup(null);
    setStoredToken(null);
    tokenExpiresAtRef.current = null;
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        pendingPasswordSetup,
        sessionPolicy,
        logoutNotice,
        clearLogoutNotice,
        consumeLogoutNotice,
        setCcpExemptSource,
        updateSessionPolicyLocal,
        checkUsername,
        login,
        completePasswordSetup,
        cancelPasswordSetup,
        logout,
        refreshUser,
      }}
    >
      {children}
      <SessionTimeoutModal
        open={Boolean(user && warningRemainingSec !== null)}
        remainingSeconds={warningRemainingSec ?? 0}
        idleTimeoutMinutes={sessionPolicy.idleTimeoutMinutes}
        extending={extendingSession}
        onExtend={() => void extendSession()}
        onLogoutNow={() => void logout()}
      />
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
