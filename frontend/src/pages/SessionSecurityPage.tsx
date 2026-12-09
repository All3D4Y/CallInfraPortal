import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  Clock,
  Loader2,
  RotateCcw,
  Save,
  ShieldCheck,
} from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import { SessionPolicyDto } from '../types/portal';
import { formatMinutesKorean } from '../components/modals/SessionTimeoutModal';

interface Props {
  onBack?: () => void;
}

const TIMEOUT_PRESETS = [
  { minutes: 15, label: '15분' },
  { minutes: 30, label: '30분' },
  { minutes: 60, label: '1시간' },
  { minutes: 120, label: '2시간' },
  { minutes: 240, label: '4시간' },
  { minutes: 480, label: '8시간' },
];

const WARNING_PRESETS = [
  { seconds: 30, label: '30초' },
  { seconds: 60, label: '60초' },
  { seconds: 120, label: '2분' },
  { seconds: 180, label: '3분' },
];

export const SessionSecurityPage: React.FC<Props> = ({ onBack }) => {
  const { updateSessionPolicyLocal } = useAuth();
  const { notify } = useToast();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedPolicy, setSavedPolicy] = useState<SessionPolicyDto | null>(null);

  const [autoLogoutEnabled, setAutoLogoutEnabled] = useState(true);
  const [idleMinutesText, setIdleMinutesText] = useState('60');
  const [warningSecondsText, setWarningSecondsText] = useState('60');
  const [showAdvanced, setShowAdvanced] = useState(false);

  const loadPolicy = useCallback(async () => {
    setLoading(true);
    try {
      const p = await api.getAdminSessionPolicy();
      setSavedPolicy(p);
      setAutoLogoutEnabled(Boolean(p.autoLogoutEnabled));
      setIdleMinutesText(String(p.idleTimeoutMinutes || 60));
      setWarningSecondsText(String(p.warningSeconds || 60));
    } catch (e: any) {
      notify(e?.message || '세션 정책을 불러오지 못했습니다.', 'err');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadPolicy();
  }, [loadPolicy]);

  const parsedMinutes = Number.parseInt(idleMinutesText.trim(), 10);
  const minutesValid = Number.isFinite(parsedMinutes) && parsedMinutes >= 5 && parsedMinutes <= 1440;
  const parsedWarning = Number.parseInt(warningSecondsText.trim(), 10);
  const maxWarnAllowed = minutesValid ? Math.min(300, Math.max(15, parsedMinutes * 60 - 30)) : 300;
  const warningValid =
    Number.isFinite(parsedWarning) && parsedWarning >= 15 && parsedWarning <= maxWarnAllowed;

  const isDirty = Boolean(
    savedPolicy &&
      (savedPolicy.autoLogoutEnabled !== autoLogoutEnabled ||
        savedPolicy.idleTimeoutMinutes !== parsedMinutes ||
        savedPolicy.warningSeconds !== parsedWarning)
  );

  const canSave = !loading && !saving && isDirty && (!autoLogoutEnabled || (minutesValid && warningValid));

  const handleSave = async () => {
    if (autoLogoutEnabled && !minutesValid) {
      notify('자동 로그아웃 시간은 5분 ~ 1440분(24시간) 사이로 입력하세요.', 'warn');
      return;
    }
    if (autoLogoutEnabled && !warningValid) {
      notify(`사전 알림 시간은 15초 ~ ${maxWarnAllowed}초 사이로 입력하세요.`, 'warn');
      return;
    }
    setSaving(true);
    try {
      const saved = await api.updateAdminSessionPolicy({
        autoLogoutEnabled,
        idleTimeoutMinutes: minutesValid ? parsedMinutes : savedPolicy?.idleTimeoutMinutes || 60,
        warningSeconds: warningValid ? parsedWarning : savedPolicy?.warningSeconds || 60,
      });
      setSavedPolicy(saved);
      setAutoLogoutEnabled(Boolean(saved.autoLogoutEnabled));
      setIdleMinutesText(String(saved.idleTimeoutMinutes));
      setWarningSecondsText(String(saved.warningSeconds));
      updateSessionPolicyLocal(saved);
      notify(
        saved.autoLogoutEnabled
          ? `자동 로그아웃이 ${formatMinutesKorean(saved.idleTimeoutMinutes)}으로 저장되었습니다.`
          : '자동 로그아웃이 비활성화되었습니다.',
        'ok'
      );
    } catch (e: any) {
      notify(e?.message || '세션 정책 저장에 실패했습니다.', 'err');
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefault = () => {
    setAutoLogoutEnabled(true);
    setIdleMinutesText('60');
    setWarningSecondsText('60');
  };

  const effectiveSummaryLabel = autoLogoutEnabled
    ? minutesValid
      ? `사용 · ${formatMinutesKorean(parsedMinutes)}`
      : '입력 확인 필요'
    : '사용 안 함';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      <div className="sub-header">
        <div className="block-title-group">
          {onBack && (
            <button type="button" className="btn xs" onClick={onBack}>
              <ArrowLeft size={12} /> 포탈 관리
            </button>
          )}
          <span className="block-title">세션 · 보안 설정</span>
          <span className={`pill ${autoLogoutEnabled ? 'ok' : 'warn'}`}>{effectiveSummaryLabel}</span>
          {isDirty && <span className="pill info">변경됨</span>}
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            type="button"
            className="btn sm"
            disabled={loading || saving || (autoLogoutEnabled && idleMinutesText === '60' && warningSecondsText === '60')}
            onClick={handleResetDefault}
          >
            <RotateCcw size={12} /> 기본값 (60분)
          </button>
          <button
            type="button"
            className="btn sm primary"
            disabled={!canSave}
            onClick={() => void handleSave()}
          >
            {saving ? <Loader2 size={12} className="spin" /> : <Save size={12} />} 설정 저장
          </button>
        </div>
      </div>

      <div style={{ flex: 1, overflow: 'auto', padding: 16 }}>
        <div style={{ maxWidth: 740, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
          {loading ? (
            <div className="card" style={{ padding: 28, textAlign: 'center', color: 'var(--muted)' }}>
              <Loader2 size={18} className="spin" style={{ marginBottom: 6 }} />
              <div style={{ fontSize: 12.5 }}>세션 정책 불러오는 중...</div>
            </div>
          ) : (
            <>
              <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div className="block-header" style={{ marginBottom: 0 }}>
                  <div className="block-title-group">
                    <Clock size={15} style={{ color: 'var(--primary)' }} />
                    <span className="block-title">자동 로그아웃 (미조작 유휴 기준)</span>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={autoLogoutEnabled}
                    className={`prov-switch${autoLogoutEnabled ? ' is-on' : ''}`}
                    onClick={() => setAutoLogoutEnabled((v) => !v)}
                  >
                    <span>{autoLogoutEnabled ? '사용' : '사용 안 함'}</span>
                    <span className="prov-switch-track">
                      <span className="prov-switch-thumb" />
                    </span>
                  </button>
                </div>

                {autoLogoutEnabled ? (
                  <>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        {TIMEOUT_PRESETS.map((preset) => {
                          const active = minutesValid && parsedMinutes === preset.minutes;
                          return (
                            <button
                              key={preset.minutes}
                              type="button"
                              className={`btn sm ${active ? 'primary' : ''}`}
                              onClick={() => setIdleMinutesText(String(preset.minutes))}
                            >
                              {preset.label}
                              {preset.minutes === 60 && (
                                <span
                                  style={{
                                    fontSize: 10,
                                    opacity: active ? 0.9 : 0.7,
                                    marginLeft: 2,
                                  }}
                                >
                                  기본
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>

                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 10,
                          flexWrap: 'wrap',
                          paddingTop: 2,
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <label className="field-label" style={{ margin: 0, whiteSpace: 'nowrap' }}>
                            직접 입력
                          </label>
                          <input
                            type="number"
                            min={5}
                            max={1440}
                            className="input sm mono"
                            style={{ width: 96 }}
                            value={idleMinutesText}
                            onChange={(e) => setIdleMinutesText(e.target.value)}
                          />
                          <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>분</span>
                        </div>
                        {minutesValid ? (
                          <span className="chip">{formatMinutesKorean(parsedMinutes)}</span>
                        ) : (
                          <span className="pill err">5 ~ 1440분 범위</span>
                        )}
                      </div>
                    </div>

                    <div
                      style={{
                        borderTop: '1px solid var(--border)',
                        paddingTop: 10,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 10,
                      }}
                    >
                      <button
                        type="button"
                        className="btn xs"
                        style={{ alignSelf: 'flex-start', gap: 6 }}
                        onClick={() => setShowAdvanced((v) => !v)}
                      >
                        {showAdvanced ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                        <span>만료 사전 알림</span>
                        <span className="chip" style={{ marginLeft: 2 }}>
                          {warningValid ? `${parsedWarning}초 전` : '확인 필요'}
                        </span>
                      </button>

                      {showAdvanced && (
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 8,
                            flexWrap: 'wrap',
                            padding: '10px 12px',
                            borderRadius: 10,
                            background: 'var(--surface-alt)',
                            border: '1px solid var(--border)',
                          }}
                        >
                          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                            {WARNING_PRESETS.filter((p) => p.seconds <= maxWarnAllowed).map((preset) => {
                              const active = warningValid && parsedWarning === preset.seconds;
                              return (
                                <button
                                  key={preset.seconds}
                                  type="button"
                                  className={`btn xs ${active ? 'primary' : ''}`}
                                  onClick={() => setWarningSecondsText(String(preset.seconds))}
                                >
                                  {preset.label}
                                </button>
                              );
                            })}
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginLeft: 'auto' }}>
                            <input
                              type="number"
                              min={15}
                              max={maxWarnAllowed}
                              className="input sm mono"
                              style={{ width: 82 }}
                              value={warningSecondsText}
                              onChange={(e) => setWarningSecondsText(e.target.value)}
                            />
                            <span style={{ fontSize: 12, color: 'var(--muted)' }}>초 전</span>
                          </div>
                          {!warningValid && (
                            <span className="pill err">15 ~ {maxWarnAllowed}초 범위</span>
                          )}
                        </div>
                      )}
                    </div>
                  </>
                ) : (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      padding: '10px 12px',
                      borderRadius: 10,
                      background: 'var(--surface-alt)',
                      border: '1px solid var(--border)',
                      fontSize: 12.5,
                      color: 'var(--muted)',
                    }}
                  >
                    <span className="pill warn">비활성</span>
                    <span>유휴 자동 로그아웃 꺼짐 · 기본 토큰 만료 24시간 적용</span>
                  </div>
                )}
              </div>

              <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div className="block-header" style={{ marginBottom: 2 }}>
                  <div className="block-title-group">
                    <ShieldCheck size={15} style={{ color: 'var(--primary)' }} />
                    <span className="block-title">정책 적용 범위</span>
                  </div>
                </div>

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '160px 1fr',
                    rowGap: 10,
                    columnGap: 12,
                    fontSize: 12.5,
                    alignItems: 'center',
                  }}
                >
                  <span style={{ color: 'var(--muted)', fontWeight: 600 }}>적용 대상</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <span className="chip">전체 계정</span>
                    <span style={{ color: 'var(--muted)' }}>관리자 전역 일괄 적용</span>
                  </div>

                  <span style={{ color: 'var(--muted)', fontWeight: 600 }}>실시간 모니터링</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <span className="pill ok">
                      <Activity size={11} /> 상시 예외
                    </span>
                    <span style={{ color: 'var(--muted)' }}>
                      실시간 모니터링 탭 · 독립 위젯 · PiP
                    </span>
                  </div>

                  <span style={{ color: 'var(--muted)', fontWeight: 600 }}>세션 동기화</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <span className="chip">서버 토큰 만료 연동</span>
                    <span className="chip">다중 탭 동기화</span>
                    <span className="chip">감사 로그 기록</span>
                  </div>

                  {savedPolicy?.updatedAt && (
                    <>
                      <span style={{ color: 'var(--muted)', fontWeight: 600 }}>최근 변경</span>
                      <span className="mono" style={{ fontSize: 12, color: 'var(--muted)' }}>
                        {savedPolicy.updatedAt}
                        {savedPolicy.updatedBy ? ` · ${savedPolicy.updatedBy}` : ''}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
