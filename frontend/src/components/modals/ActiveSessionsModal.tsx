import React, { useCallback, useEffect, useState } from 'react';
import { Activity, Clock, Loader2, LogOut, Monitor, RefreshCw, Users, X } from 'lucide-react';
import { api } from '../../api/client';
import { ActiveSessionDto, ActiveSessionsResponse } from '../../types/portal';
import { useToast } from '../Toast';

interface Props {
  open: boolean;
  onClose: () => void;
  onSessionsUpdated?: (data: ActiveSessionsResponse) => void;
}

export function formatRelativeSecKo(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  if (s < 15) return '방금 전';
  if (s < 60) return `${s}초 전`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}분 전`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem > 0 ? `${h}시간 ${rem}분 전` : `${h}시간 전`;
}

export function formatSessionDurationKo(minutes: number): string {
  const m = Math.max(0, Math.floor(minutes));
  if (m < 1) return '1분 미만';
  if (m < 60) return `${m}분`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem > 0 ? `${h}시간 ${rem}분` : `${h}시간`;
}

function roleBadgeClass(role: string): string {
  const r = (role || '').toUpperCase();
  if (r === 'ADMIN') return 'err';
  if (r === 'OPERATOR') return 'info';
  if (r === 'STAFF') return 'ok';
  return 'neutral';
}

function roleLabelKo(role: string): string {
  const r = (role || '').toUpperCase();
  if (r === 'ADMIN') return 'ADMIN';
  if (r === 'OPERATOR') return '운영자';
  if (r === 'STAFF') return '매니저';
  return '뷰어';
}

function statusPillClass(s: ActiveSessionDto): string {
  if (s.status === 'CCP') return 'ok';
  if (s.status === 'ACTIVE') return 'info';
  return 'warn';
}

export const ActiveSessionsModal: React.FC<Props> = ({ open, onClose, onSessionsUpdated }) => {
  const { notify } = useToast();
  const [data, setData] = useState<ActiveSessionsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [confirmUser, setConfirmUser] = useState<string | null>(null);
  const [kickingUser, setKickingUser] = useState<string | null>(null);

  const loadSessions = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const res = await api.getActiveSessions();
        setData(res);
        onSessionsUpdated?.(res);
      } catch (e: any) {
        if (!silent) notify(e?.message || '접속자 목록 조회 실패', 'err');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [notify, onSessionsUpdated]
  );

  useEffect(() => {
    if (!open) {
      setConfirmUser(null);
      return;
    }
    void loadSessions(false);
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadSessions(true);
      }
    }, 10_000);
    return () => window.clearInterval(id);
  }, [open, loadSessions]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (confirmUser) setConfirmUser(null);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, confirmUser, onClose]);

  const handleForceLogout = async (username: string) => {
    setKickingUser(username);
    try {
      const resp = await api.forceLogoutSession(username);
      notify(resp?.message || `${username} 세션을 종료했습니다.`, 'ok');
      setConfirmUser(null);
      await loadSessions(true);
    } catch (e: any) {
      notify(e?.message || '강제 로그아웃 실패', 'err');
    } finally {
      setKickingUser(null);
    }
  };

  if (!open) return null;

  const sessions = data?.sessions || [];

  return (
    <div className="modal-backdrop" style={{ zIndex: 9600 }} onClick={onClose}>
      <div
        className="modal-card"
        style={{ width: 920, maxWidth: 'calc(100vw - 32px)', maxHeight: '82vh', display: 'flex', flexDirection: 'column' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span className="live-session-dot is-online" />
            <span style={{ fontWeight: 800, fontSize: 14 }}>현재 접속 사용자</span>
            <span className="pill ok mono">{data?.totalCount ?? 0}명</span>
            {data && data.ccpCount > 0 && (
              <span className="chip mono" style={{ fontSize: 11 }}>
                <Monitor size={11} /> CCP {data.ccpCount}
              </span>
            )}
            {data && data.activeCount > 0 && (
              <span className="chip mono" style={{ fontSize: 11 }}>
                <Activity size={11} /> 활성 {data.activeCount}
              </span>
            )}
            {data && data.idleCount > 0 && (
              <span className="chip mono" style={{ fontSize: 11 }}>
                <Clock size={11} /> 유휴 {data.idleCount}
              </span>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {data?.generatedAt && (
              <span className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>
                {data.generatedAt.slice(11)}
              </span>
            )}
            <button
              type="button"
              className="btn xs"
              disabled={loading}
              onClick={() => void loadSessions(false)}
            >
              <RefreshCw size={11} className={loading ? 'spin' : undefined} /> 새로고침
            </button>
            <button type="button" className="btn xs" onClick={onClose} aria-label="닫기">
              <X size={14} />
            </button>
          </div>
        </div>

        <div className="modal-body" style={{ padding: 14, overflow: 'auto', flex: 1 }}>
          {loading && !data ? (
            <div style={{ padding: 40, textAlign: 'center', color: 'var(--muted)' }}>
              <Loader2 size={18} className="spin" style={{ verticalAlign: 'middle', marginRight: 8 }} />
              접속 세션 조회 중...
            </div>
          ) : sessions.length === 0 ? (
            <div style={{ padding: 40, textAlign: 'center', color: 'var(--muted)' }}>
              <Users size={22} style={{ marginBottom: 8, opacity: 0.6 }} />
              <div>현재 활성 접속 세션이 없습니다.</div>
            </div>
          ) : (
            <div style={{ border: '1px solid var(--border)', borderRadius: 10, overflow: 'auto' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>사용자</th>
                    <th style={{ width: 150 }}>역할 · 센터</th>
                    <th style={{ width: 210 }}>상태 · 현재 화면</th>
                    <th style={{ width: 175 }}>접속 IP · 환경</th>
                    <th style={{ width: 135, textAlign: 'right' }}>최근 활동</th>
                    <th style={{ width: 118, textAlign: 'right' }}>제어</th>
                  </tr>
                </thead>
                <tbody>
                  {sessions.map((s) => {
                    const confirming = confirmUser === s.username;
                    const kicking = kickingUser === s.username;
                    const tooltipText = `로그인: ${s.loginAt || '-'} (${formatSessionDurationKo(s.sessionDurationMinutes)} 경과)\n최근 활동: ${s.lastActiveAt || '-'}`;
                    return (
                      <tr key={s.username}>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <span style={{ fontWeight: 700 }}>{s.displayName}</span>
                            <span className="mono" style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                              ({s.username})
                            </span>
                            {s.currentUser && (
                              <span className="pill neutral" style={{ fontSize: 10 }}>본인</span>
                            )}
                          </div>
                        </td>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                            <span className={`pill ${roleBadgeClass(s.role)}`}>{roleLabelKo(s.role)}</span>
                            {s.assignedCenters.length > 0 && (
                              <span className="chip" style={{ fontSize: 10.5 }}>
                                {s.assignedCenters[0]}
                                {s.assignedCenters.length > 1 ? ` +${s.assignedCenters.length - 1}` : ''}
                              </span>
                            )}
                          </div>
                        </td>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                            <span className={`pill ${statusPillClass(s)}`}>
                              <span className="dot" />
                              {s.modeLabel}
                            </span>
                            {s.currentTarget && (
                              <span style={{ fontSize: 12, color: 'var(--text)', fontWeight: 600 }}>
                                {s.currentTarget}
                              </span>
                            )}
                          </div>
                        </td>
                        <td>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                            <span className="mono" style={{ fontSize: 12, fontWeight: 600 }}>
                              {s.clientIp || '-'}
                            </span>
                            {s.clientEnv && (
                              <span style={{ fontSize: 11, color: 'var(--muted)' }}>{s.clientEnv}</span>
                            )}
                          </div>
                        </td>
                        <td style={{ textAlign: 'right' }} title={tooltipText}>
                          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 1 }}>
                            <span className="mono" style={{ fontSize: 12, fontWeight: 600 }}>
                              {s.status === 'CCP' ? '실시간' : formatRelativeSecKo(s.idleSeconds)}
                            </span>
                            <span className="mono" style={{ fontSize: 10.5, color: 'var(--muted)' }}>
                              {formatSessionDurationKo(s.sessionDurationMinutes)} 접속
                            </span>
                          </div>
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          {s.currentUser ? (
                            <span style={{ fontSize: 11, color: 'var(--muted)' }}>현재 세션</span>
                          ) : confirming ? (
                            <div style={{ display: 'inline-flex', gap: 4 }}>
                              <button
                                type="button"
                                className="btn xs danger"
                                disabled={kicking}
                                onClick={() => void handleForceLogout(s.username)}
                              >
                                {kicking ? <Loader2 size={11} className="spin" /> : '종료'}
                              </button>
                              <button
                                type="button"
                                className="btn xs"
                                disabled={kicking}
                                onClick={() => setConfirmUser(null)}
                              >
                                취소
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="btn xs danger"
                              onClick={() => setConfirmUser(s.username)}
                            >
                              <LogOut size={11} /> 강제 종료
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
