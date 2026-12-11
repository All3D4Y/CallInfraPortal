import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Edit3,
  Loader2,
  Lock,
  Network,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import { IpAllowlistEntryDto, IpAllowlistResponse, SessionPolicyDto } from '../types/portal';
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

function previewCidrInput(raw: string): { normalized?: string; error?: string } {
  const s0 = raw.trim();
  if (!s0) return {};
  let s = s0;
  const shortM = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.?$/.exec(s);
  if (shortM) {
    s = `${shortM[1]}.${shortM[2]}.${shortM[3]}.0/24`;
  }
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?:\/(\d{1,2}))?$/.exec(s);
  if (!m) {
    return { error: '형식 예: 10.62.136 또는 10.62.136.0/24' };
  }
  const octets = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
  if (octets.some((o) => o < 0 || o > 255)) {
    return { error: 'IPv4 옥텟 범위(0~255) 초과' };
  }
  const prefix = m[5] !== undefined ? Number(m[5]) : 32;
  if (prefix < 16 || prefix > 32) {
    return { error: '서브넷 마스크는 /16 ~ /32 범위만 허용' };
  }
  if (octets[0] === 0 || octets[0] === 127 || octets[0] >= 224) {
    return { error: '0.x / 127.x / 224+ 대역은 등록 불가' };
  }
  const ipNum =
    (((octets[0] << 24) >>> 0) | (octets[1] << 16) | (octets[2] << 8) | octets[3]) >>> 0;
  const mask = prefix === 0 ? 0 : ((0xffffffff << (32 - prefix)) >>> 0);
  const net = (ipNum & mask) >>> 0;
  const formatted = `${(net >>> 24) & 255}.${(net >>> 16) & 255}.${(net >>> 8) & 255}.${net & 255}/${prefix}`;
  return { normalized: formatted };
}

export const SessionSecurityPage: React.FC<Props> = ({ onBack }) => {
  const { updateSessionPolicyLocal } = useAuth();
  const { notify } = useToast();

  // Session idle timeout state
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedPolicy, setSavedPolicy] = useState<SessionPolicyDto | null>(null);
  const [autoLogoutEnabled, setAutoLogoutEnabled] = useState(true);
  const [idleMinutesText, setIdleMinutesText] = useState('60');
  const [warningSecondsText, setWarningSecondsText] = useState('60');
  const [showAdvanced, setShowAdvanced] = useState(false);

  // Firewalld IP allowlist state
  const [allowlist, setAllowlist] = useState<IpAllowlistResponse | null>(null);
  const [ipLoading, setIpLoading] = useState(true);
  const [ipBusy, setIpBusy] = useState(false);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [addCidr, setAddCidr] = useState('');
  const [addMemo, setAddMemo] = useState('');
  const [removeTarget, setRemoveTarget] = useState<IpAllowlistEntryDto | null>(null);
  const [editingMemoCidr, setEditingMemoCidr] = useState<string | null>(null);
  const [editingMemoVal, setEditingMemoVal] = useState('');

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

  const loadAllowlist = useCallback(async () => {
    setIpLoading(true);
    try {
      const res = await api.getAdminIpAllowlist();
      setAllowlist(res);
    } catch (e: any) {
      notify(e?.message || '접근 허용 대역을 불러오지 못했습니다.', 'err');
    } finally {
      setIpLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadPolicy();
    void loadAllowlist();
  }, [loadPolicy, loadAllowlist]);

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

  const addPreview = useMemo(() => previewCidrInput(addCidr), [addCidr]);
  const isDuplicateCidr = Boolean(
    addPreview.normalized && allowlist?.entries?.some((e) => e.cidr === addPreview.normalized)
  );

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

  const handleAddAllowlist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addPreview.normalized || isDuplicateCidr) return;
    setIpBusy(true);
    try {
      const next = await api.addAdminIpAllowlist(addCidr.trim(), addMemo.trim());
      setAllowlist(next);
      setAddModalOpen(false);
      setAddCidr('');
      setAddMemo('');
      notify(`접근 허용 대역 ${addPreview.normalized} 추가 및 방화벽 반영 완료`, 'ok');
    } catch (err: any) {
      notify(err?.message || '접근 허용 대역 추가 실패', 'err');
    } finally {
      setIpBusy(false);
    }
  };

  const handleRemoveAllowlist = async () => {
    if (!removeTarget) return;
    setIpBusy(true);
    try {
      const targetCidr = removeTarget.cidr;
      const next = await api.removeAdminIpAllowlist(targetCidr);
      setAllowlist(next);
      setRemoveTarget(null);
      notify(`접근 허용 대역 ${targetCidr} 삭제 및 방화벽 반영 완료`, 'ok');
    } catch (err: any) {
      notify(err?.message || '접근 허용 대역 삭제 실패', 'err');
    } finally {
      setIpBusy(false);
    }
  };

  const handleSaveMemo = async (cidr: string) => {
    setIpBusy(true);
    try {
      const next = await api.updateAdminIpAllowlistMemo(cidr, editingMemoVal.trim());
      setAllowlist(next);
      setEditingMemoCidr(null);
      setEditingMemoVal('');
      notify('메모가 저장되었습니다.', 'ok');
    } catch (err: any) {
      notify(err?.message || '메모 저장 실패', 'err');
    } finally {
      setIpBusy(false);
    }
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
        <div style={{ maxWidth: 820, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
          {loading ? (
            <div className="card" style={{ padding: 28, textAlign: 'center', color: 'var(--muted)' }}>
              <Loader2 size={18} className="spin" style={{ marginBottom: 6 }} />
              <div style={{ fontSize: 12.5 }}>세션 정책 불러오는 중...</div>
            </div>
          ) : (
            <>
              {/* 1. Auto-Logout Idle Policy */}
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

                <div
                  style={{
                    borderTop: '1px solid var(--border)',
                    paddingTop: 10,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: 8,
                    fontSize: 12,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <span className="pill ok">
                      <Activity size={11} /> 실시간 모니터링 · 위젯 · PiP 상시 예외
                    </span>
                    <span className="chip">서버 토큰 연동</span>
                    <span className="chip">다중 탭 동기화</span>
                  </div>
                  {savedPolicy?.updatedAt && (
                    <span className="mono" style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                      {savedPolicy.updatedAt}
                      {savedPolicy.updatedBy ? ` · ${savedPolicy.updatedBy}` : ''}
                    </span>
                  )}
                </div>
              </div>

              {/* 2. Firewalld Port 9443 IP Allowlist (Super-admin only write) */}
              <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className="block-header" style={{ marginBottom: 0, flexWrap: 'wrap', gap: 8 }}>
                  <div className="block-title-group" style={{ flexWrap: 'wrap' }}>
                    <Network size={15} style={{ color: 'var(--primary)' }} />
                    <span className="block-title">접근 허용 대역</span>
                    <span className="chip mono">HTTPS {allowlist?.port ?? 9443}/tcp</span>
                    {allowlist && (
                      <span className="chip mono">{allowlist.entries.length}개</span>
                    )}
                    {allowlist?.clientIp && (
                      <span className="pill ok mono">내 IP {allowlist.clientIp}</span>
                    )}
                    {allowlist && !allowlist.canManage && (
                      <span className="pill neutral">
                        <Lock size={11} /> 슈퍼계정(admin) 전용
                      </span>
                    )}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <button
                      type="button"
                      className="btn xs"
                      disabled={ipLoading || ipBusy}
                      onClick={() => void loadAllowlist()}
                    >
                      <RefreshCw size={11} className={ipLoading ? 'spin' : undefined} /> 새로고침
                    </button>
                    {allowlist?.canManage && (
                      <button
                        type="button"
                        className="btn sm primary"
                        disabled={ipLoading || ipBusy || !allowlist.firewalldActive}
                        onClick={() => {
                          setAddCidr('');
                          setAddMemo('');
                          setAddModalOpen(true);
                        }}
                      >
                        <Plus size={12} /> 대역 추가
                      </button>
                    )}
                  </div>
                </div>

                {ipLoading && !allowlist ? (
                  <div style={{ padding: 20, textAlign: 'center', color: 'var(--muted)', fontSize: 12.5 }}>
                    <Loader2 size={15} className="spin" style={{ marginRight: 6 }} />
                    방화벽 허용 대역 조회 중...
                  </div>
                ) : allowlist?.error ? (
                  <div
                    className="prov-warn-banner"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      padding: '10px 12px',
                      borderRadius: 9,
                      fontSize: 12.5,
                    }}
                  >
                    <AlertTriangle size={14} style={{ flexShrink: 0 }} />
                    <span>{allowlist.error}</span>
                  </div>
                ) : (
                  <div style={{ border: '1px solid var(--border)', borderRadius: 9, overflow: 'hidden' }}>
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th style={{ width: 175 }}>허용 대역 (CIDR)</th>
                          <th>메모</th>
                          <th style={{ width: 155 }}>상태</th>
                          {allowlist?.canManage && <th style={{ width: 112 }}>작업</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {!allowlist || allowlist.entries.length === 0 ? (
                          <tr>
                            <td
                              colSpan={allowlist?.canManage ? 4 : 3}
                              style={{ textAlign: 'center', padding: 22, color: 'var(--muted)' }}
                            >
                              등록된 9443/tcp 허용 대역이 없습니다.
                            </td>
                          </tr>
                        ) : (
                          allowlist.entries.map((entry) => {
                            const isEditing = editingMemoCidr === entry.cidr;
                            return (
                              <tr key={entry.cidr}>
                                <td className="mono" style={{ fontWeight: 700 }}>
                                  {entry.cidr}
                                </td>
                                <td>
                                  {isEditing ? (
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                                      <input
                                        className="input sm"
                                        value={editingMemoVal}
                                        autoFocus
                                        maxLength={120}
                                        placeholder="메모 입력"
                                        onChange={(e) => setEditingMemoVal(e.target.value)}
                                        onKeyDown={(e) => {
                                          if (e.key === 'Enter') {
                                            e.preventDefault();
                                            void handleSaveMemo(entry.cidr);
                                          } else if (e.key === 'Escape') {
                                            setEditingMemoCidr(null);
                                          }
                                        }}
                                      />
                                      <button
                                        type="button"
                                        className="btn xs primary"
                                        disabled={ipBusy}
                                        onClick={() => void handleSaveMemo(entry.cidr)}
                                        aria-label="저장"
                                      >
                                        <Check size={12} />
                                      </button>
                                      <button
                                        type="button"
                                        className="btn xs"
                                        disabled={ipBusy}
                                        onClick={() => setEditingMemoCidr(null)}
                                        aria-label="취소"
                                      >
                                        <X size={12} />
                                      </button>
                                    </div>
                                  ) : (
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                      <span style={{ color: entry.memo ? 'var(--text)' : 'var(--muted)' }}>
                                        {entry.memo || '-'}
                                      </span>
                                      {entry.createdAt && (
                                        <span className="mono" style={{ fontSize: 10.5, color: 'var(--muted)' }}>
                                          {entry.createdAt.slice(0, 10)}
                                        </span>
                                      )}
                                    </div>
                                  )}
                                </td>
                                <td>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                                    {entry.containsClientIp && (
                                      <span className="pill ok">현재 접속</span>
                                    )}
                                    {entry.protectedRule ? (
                                      <span className="pill neutral" title={entry.protectedReason}>
                                        <Lock size={10} /> {entry.protectedReason || '보호'}
                                      </span>
                                    ) : (
                                      !entry.containsClientIp && <span className="chip">허용</span>
                                    )}
                                  </div>
                                </td>
                                {allowlist.canManage && (
                                  <td>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                                      <button
                                        type="button"
                                        className="btn xs"
                                        disabled={ipBusy || isEditing}
                                        title="메모 수정"
                                        onClick={() => {
                                          setEditingMemoCidr(entry.cidr);
                                          setEditingMemoVal(entry.memo || '');
                                        }}
                                      >
                                        <Edit3 size={11} />
                                      </button>
                                      <button
                                        type="button"
                                        className="btn xs danger"
                                        disabled={ipBusy || entry.protectedRule}
                                        title={entry.protectedRule ? entry.protectedReason : `${entry.cidr} 삭제`}
                                        onClick={() => setRemoveTarget(entry)}
                                      >
                                        <Trash2 size={11} /> 삭제
                                      </button>
                                    </div>
                                  </td>
                                )}
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                )}

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    flexWrap: 'wrap',
                    fontSize: 11.5,
                    color: 'var(--muted)',
                  }}
                >
                  <ShieldCheck size={13} style={{ color: 'var(--primary)' }} />
                  <span>firewalld({allowlist?.zone || 'public'}) 9443/tcp 전용 · /16~/32 IPv4 · 현재 접속 대역 삭제 차단</span>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Add Subnet Modal */}
      {addModalOpen && (
        <div className="modal-backdrop" onClick={() => !ipBusy && setAddModalOpen(false)}>
          <div className="modal-card" style={{ width: 440 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className="chip mono">9443/tcp</span>
                <span style={{ fontWeight: 700, fontSize: 13.5 }}>접근 허용 대역 추가</span>
              </div>
              <button type="button" className="btn xs" disabled={ipBusy} onClick={() => setAddModalOpen(false)}>
                <X size={13} />
              </button>
            </div>
            <form onSubmit={(e) => void handleAddAllowlist(e)}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div>
                  <label className="field-label">IP 또는 대역 (IPv4 / CIDR) *</label>
                  <input
                    className="input mono"
                    value={addCidr}
                    autoFocus
                    placeholder="10.62.136 또는 10.62.136.0/24"
                    onChange={(e) => setAddCidr(e.target.value)}
                  />
                  {addCidr.trim() && (
                    <div style={{ marginTop: 6, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      {addPreview.error ? (
                        <span className="pill err">{addPreview.error}</span>
                      ) : isDuplicateCidr ? (
                        <span className="pill warn">이미 등록된 대역 ({addPreview.normalized})</span>
                      ) : addPreview.normalized ? (
                        <span className="pill ok mono">적용 규칙: {addPreview.normalized}</span>
                      ) : null}
                    </div>
                  )}
                </div>

                <div>
                  <label className="field-label">메모 (선택)</label>
                  <input
                    className="input"
                    value={addMemo}
                    maxLength={120}
                    placeholder="예: 136 대역 상담센터"
                    onChange={(e) => setAddMemo(e.target.value)}
                  />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn sm" disabled={ipBusy} onClick={() => setAddModalOpen(false)}>
                  취소
                </button>
                <button
                  type="submit"
                  className="btn sm primary"
                  disabled={ipBusy || !addPreview.normalized || isDuplicateCidr}
                >
                  {ipBusy ? <Loader2 size={12} className="spin" /> : <Plus size={12} />}
                  <span>{ipBusy ? '반영 중...' : '허용 대역 추가'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirm Modal */}
      {removeTarget && (
        <div className="modal-backdrop" onClick={() => !ipBusy && setRemoveTarget(null)}>
          <div className="modal-card" style={{ width: 420 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className="pill err">삭제 확인</span>
                <span style={{ fontWeight: 700, fontSize: 13.5 }}>접근 허용 대역 제거</span>
              </div>
              <button type="button" className="btn xs" disabled={ipBusy} onClick={() => setRemoveTarget(null)}>
                <X size={13} />
              </button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: 9,
                  background: 'var(--surface-alt)',
                  border: '1px solid var(--border)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <span className="mono" style={{ fontWeight: 800, fontSize: 14 }}>
                  {removeTarget.cidr}
                </span>
                {removeTarget.memo && <span className="chip">{removeTarget.memo}</span>}
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                포트 9443/tcp 허용 목록에서 제거하며 즉시 방화벽에 반영됩니다.
              </div>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn sm" disabled={ipBusy} onClick={() => setRemoveTarget(null)}>
                취소
              </button>
              <button
                type="button"
                className="btn sm danger"
                disabled={ipBusy}
                onClick={() => void handleRemoveAllowlist()}
              >
                {ipBusy ? <Loader2 size={12} className="spin" /> : <Trash2 size={12} />}
                <span>{ipBusy ? '적용 중...' : '삭제 적용'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
