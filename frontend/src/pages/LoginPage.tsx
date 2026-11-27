import React, { useEffect, useState } from 'react';
import { Lock, Moon, Server, Sun, User } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { api } from '../api/client';
import { HealthResponse } from '../types/portal';

export const LoginPage: React.FC = () => {
  const { login } = useAuth();
  const { isDark, toggleLightDark } = useTheme();
  const [username, setUsername] = useState(() => localStorage.getItem('last_portal_username') || 'admin');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [health, setHealth] = useState<HealthResponse | null>(null);

  useEffect(() => {
    api.health().then(setHealth).catch(() => {});
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password) {
      setError('아이디와 비밀번호를 입력하세요.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await login(username.trim(), password);
      localStorage.setItem('last_portal_username', username.trim());
    } catch (err: any) {
      setError(err.message || '로그인에 실패했습니다.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'var(--app-bg)',
        padding: 20,
        position: 'relative',
      }}
    >
      <button
        type="button"
        className="btn sm"
        onClick={toggleLightDark}
        style={{ position: 'absolute', top: 18, right: 18 }}
      >
        {isDark ? <Sun size={14} /> : <Moon size={14} />}
        <span>{isDark ? 'Light 모드' : 'Dark 모드'}</span>
      </button>

      <div
        className="card"
        style={{
          width: '100%',
          maxWidth: 420,
          padding: '28px 26px',
          boxShadow: '0 16px 40px rgba(0, 0, 0, 0.14)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
          <div
            style={{
              width: 36,
              height: 36,
              borderRadius: 9,
              background: 'var(--primary)',
              color: 'var(--primary-fg)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 800,
              fontSize: 15,
            }}
          >
            CI
          </div>
          <div>
            <div style={{ fontSize: 17, fontWeight: 800 }}>Call Infra Portal</div>
            <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
              Genesys Config · Alcatel OXE · 선번장 통합 관리
            </div>
          </div>
        </div>

        <div
          style={{
            marginTop: 14,
            marginBottom: 18,
            padding: '8px 10px',
            borderRadius: 7,
            background: 'var(--surface-alt)',
            border: '1px solid var(--border)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: 11.5,
          }}
        >
          <span style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--muted)' }}>
            <Server size={13} />
            Config Server
          </span>
          {health ? (
            <span className={`pill ${health.connected ? 'ok' : 'warn'}`}>
              <span className="dot" />
              {health.connected ? `연결됨 (${health.activeEndpoint || 'Primary'})` : '대기/오프라인'}
            </span>
          ) : (
            <span className="pill">상태 확인 중...</span>
          )}
        </div>

        <form onSubmit={handleSubmit}>
          <div style={{ marginBottom: 12 }}>
            <label className="field-label">운영자 아이디</label>
            <div style={{ position: 'relative' }}>
              <User
                size={14}
                style={{
                  position: 'absolute',
                  left: 10,
                  top: 9,
                  color: 'var(--muted)',
                  pointerEvents: 'none',
                }}
              />
              <input
                className="input"
                style={{ paddingLeft: 32 }}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="admin"
                autoFocus
              />
            </div>
          </div>

          <div style={{ marginBottom: 16 }}>
            <label className="field-label">비밀번호</label>
            <div style={{ position: 'relative' }}>
              <Lock
                size={14}
                style={{
                  position: 'absolute',
                  left: 10,
                  top: 9,
                  color: 'var(--muted)',
                  pointerEvents: 'none',
                }}
              />
              <input
                type="password"
                className="input"
                style={{ paddingLeft: 32 }}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="비밀번호 입력"
              />
            </div>
          </div>

          {error && (
            <div
              className="pill err"
              style={{ width: '100%', justifyContent: 'flex-start', padding: '7px 10px', marginBottom: 14 }}
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            className="btn primary"
            disabled={busy}
            style={{ width: '100%', height: 38, fontSize: 13.5 }}
          >
            {busy ? '인증 확인 중...' : '포탈 로그인'}
          </button>
        </form>
      </div>

      <div style={{ marginTop: 14, fontSize: 11.5, color: 'var(--muted)' }}>
        UCESS Partners · Call Infrastructure Admin Portal v1.0.0
      </div>
    </div>
  );
};
