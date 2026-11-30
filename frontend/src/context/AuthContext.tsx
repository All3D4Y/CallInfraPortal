import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, getStoredToken, setStoredToken, setUnauthorizedHandler } from '../api/client';
import { UserInfo } from '../types/portal';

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
  checkUsername: async () => ({ next: 'password', username: '', displayName: '', role: '' }),
  login: async () => {},
  completePasswordSetup: async () => {},
  cancelPasswordSetup: () => {},
  logout: async () => {},
  refreshUser: async () => {},
});

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserInfo | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [pendingPasswordSetup, setPendingPasswordSetup] = useState<PendingPasswordSetup | null>(null);

  const handleUnauthorized = useCallback(() => {
    setUser(null);
    setPendingPasswordSetup(null);
  }, []);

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
      const info = await api.me();
      setUser(info);
    } catch {
      setStoredToken(null);
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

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
    setPendingPasswordSetup(null);
    setStoredToken(resp.token);
    setUser(resp.user);
  };

  const completePasswordSetup = async (newPassword: string) => {
    if (!pendingPasswordSetup) {
      throw new Error('비밀번호 설정 세션이 만료되었습니다. 다시 로그인해 주세요.');
    }
    const resp = await api.completeInitialPassword(pendingPasswordSetup.setupToken, newPassword);
    if (!resp.token) {
      throw new Error('인증 토큰을 발급받지 못했습니다.');
    }
    setPendingPasswordSetup(null);
    setStoredToken(resp.token);
    setUser(resp.user);
  };

  const cancelPasswordSetup = () => {
    setPendingPasswordSetup(null);
  };

  const logout = async () => {
    try {
      await api.logout();
    } catch {
      // ignore network failures on logout
    }
    setPendingPasswordSetup(null);
    setStoredToken(null);
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        pendingPasswordSetup,
        checkUsername,
        login,
        completePasswordSetup,
        cancelPasswordSetup,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
