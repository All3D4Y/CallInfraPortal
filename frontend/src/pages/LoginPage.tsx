import React, { useState } from 'react';
import { ArrowLeft, CheckCircle2, KeyRound, Lock, Moon, Sun, User } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

export const LoginPage: React.FC = () => {
  const { login, pendingPasswordSetup, completePasswordSetup, cancelPasswordSetup } = useAuth();
  const { isDark, toggleLightDark } = useTheme();
  const [username, setUsername] = useState(() => localStorage.getItem('last_portal_username') || 'admin');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // First-login / password-reset setup state
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [setupError, setSetupError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim()) {
      setError('아이디를 입력하세요.');
      return;
    }
    setBusy(true);
    setError('');
    setSetupError('');
    setNewPassword('');
    setConfirmPassword('');
    try {
      await login(username.trim(), password);
      localStorage.setItem('last_portal_username', username.trim());
    } catch (err: any) {
      setError(err.message || '로그인에 실패했습니다.');
    } finally {
      setBusy(false);
    }
  };

  const handleCompleteSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newPassword.trim();
    if (trimmed.length < 6) {
      setSetupError('비밀번호는 최소 6자 이상 입력하세요.');
      return;
    }
    if (trimmed !== confirmPassword.trim()) {
      setSetupError('새 비밀번호와 비밀번호 확인이 일치하지 않습니다.');
      return;
    }
    setBusy(true);
    setSetupError('');
    try {
      await completePasswordSetup(trimmed);
      localStorage.setItem('last_portal_username', pendingPasswordSetup?.username || username.trim());
    } catch (err: any) {
      setSetupError(err.message || '비밀번호 설정에 실패했습니다.');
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

        {!pendingPasswordSetup ? (
          <form onSubmit={handleSubmit} style={{ marginTop: 18 }}>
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
                  placeholder="아이디 입력"
                  autoFocus
                />
              </div>
            </div>

            <div style={{ marginBottom: 14 }}>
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
                  placeholder="비밀번호 입력 (신규 계정은 비워두고 로그인)"
                />
              </div>
              <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 5 }}>
                최초 로그인 계정은 아이디만 입력 후 로그인하면 비밀번호 설정 창으로 이동합니다.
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
        ) : (
          <form onSubmit={handleCompleteSetup} style={{ marginTop: 16 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '9px 11px',
                borderRadius: 8,
                background: 'var(--chip-bg)',
                border: '1px solid var(--primary)',
                marginBottom: 14,
                fontSize: 12.5,
              }}
            >
              <KeyRound size={16} style={{ color: 'var(--primary)', flexShrink: 0 }} />
              <div>
                <div style={{ fontWeight: 700, color: 'var(--text)' }}>최초 로그인 비밀번호 설정</div>
                <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 2 }}>
                  {pendingPasswordSetup.displayName} ({pendingPasswordSetup.username}) · {pendingPasswordSetup.role}
                </div>
              </div>
            </div>

            <div style={{ marginBottom: 11 }}>
              <label className="field-label">새 비밀번호 (6자 이상) *</label>
              <input
                type="password"
                className="input"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="사용할 비밀번호 (6자 이상)"
                autoFocus
              />
            </div>

            <div style={{ marginBottom: 14 }}>
              <label className="field-label">새 비밀번호 확인 *</label>
              <input
                type="password"
                className="input"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="비밀번호 재입력"
              />
            </div>

            {setupError && (
              <div
                className="pill err"
                style={{ width: '100%', justifyContent: 'flex-start', padding: '7px 10px', marginBottom: 12 }}
              >
                {setupError}
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <button
                type="submit"
                className="btn primary"
                disabled={busy}
                style={{ width: '100%', height: 38, fontSize: 13.5 }}
              >
                <CheckCircle2 size={14} />
                <span>{busy ? '설정 적용 중...' : '비밀번호 설정 완료 및 로그인'}</span>
              </button>
              <button
                type="button"
                className="btn sm"
                disabled={busy}
                onClick={() => {
                  setPassword('');
                  setSetupError('');
                  cancelPasswordSetup();
                }}
                style={{ width: '100%', height: 32 }}
              >
                <ArrowLeft size={13} />
                <span>다른 계정으로 돌아가기</span>
              </button>
            </div>
          </form>
        )}
      </div>

      <div style={{ marginTop: 14, fontSize: 11.5, color: 'var(--muted)' }}>
        UCESS Partners · Call Infrastructure Admin Portal v1.0.0
      </div>
    </div>
  );
};
