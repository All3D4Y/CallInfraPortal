import React, { useEffect, useRef } from 'react';
import { Clock, LogOut, RefreshCw } from 'lucide-react';

interface Props {
  open: boolean;
  remainingSeconds: number;
  idleTimeoutMinutes: number;
  extending: boolean;
  onExtend: () => void;
  onLogoutNow: () => void;
}

function formatCountdown(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatMinutesKorean(minutes: number): string {
  const m = Math.max(1, Math.round(minutes));
  const hours = Math.floor(m / 60);
  const rem = m % 60;
  if (hours > 0 && rem > 0) return `${hours}시간 ${rem}분`;
  if (hours > 0) return `${hours}시간`;
  return `${m}분`;
}

export const SessionTimeoutModal: React.FC<Props> = ({
  open,
  remainingSeconds,
  idleTimeoutMinutes,
  extending,
  onExtend,
  onLogoutNow,
}) => {
  const extendBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    extendBtnRef.current?.focus();
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      style={{ zIndex: 9950 }}
      onClick={(e) => e.stopPropagation()}
    >
      <div
        className="modal-card"
        style={{ width: 420, maxWidth: 'calc(100vw - 32px)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="pill warn">자동 로그아웃</span>
            <span style={{ fontWeight: 700, fontSize: 13.5 }}>세션 만료 임박</span>
          </div>
          <span className="mono" style={{ fontSize: 12.5, fontWeight: 800, color: 'var(--err)' }}>
            {formatCountdown(remainingSeconds)}
          </span>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 14,
              padding: '14px 16px',
              borderRadius: 12,
              background: 'var(--warn-bg)',
              border: '1px solid var(--warn-border)',
            }}
          >
            <div
              style={{
                width: 44,
                height: 44,
                borderRadius: 12,
                background: 'var(--surface)',
                border: '1px solid var(--warn-border)',
                color: 'var(--warn-fg)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Clock size={22} />
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text)' }}>
                {remainingSeconds}초 후 자동 로그아웃됩니다
              </div>
              <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 3 }}>
                미조작 기준 {formatMinutesKorean(idleTimeoutMinutes)} 경과
              </div>
            </div>
          </div>
        </div>

        <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
          <button
            type="button"
            className="btn sm danger"
            disabled={extending}
            onClick={onLogoutNow}
          >
            <LogOut size={13} />
            <span>지금 로그아웃</span>
          </button>
          <button
            ref={extendBtnRef}
            type="button"
            className="btn primary"
            disabled={extending}
            onClick={onExtend}
          >
            <RefreshCw size={13} className={extending ? 'spin' : undefined} />
            <span>{extending ? '연장 중...' : '로그인 연장'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
