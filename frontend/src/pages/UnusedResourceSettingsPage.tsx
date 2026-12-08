import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Clock,
  Database,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Trash2,
} from 'lucide-react';
import { api } from '../api/client';
import { useToast } from '../components/Toast';
import {
  UnusedPolicyDto,
  UnusedStageRuleDto,
  UnusedSyncStatusResponse,
} from '../types/portal';

interface Props {
  onBack?: () => void;
}

const COLOR_PRESETS = [
  '#10b981',
  '#3b82f6',
  '#f59e0b',
  '#f97316',
  '#ef4444',
  '#dc2626',
  '#991b1b',
  '#7c3aed',
  '#64748b',
];

const DEFAULT_STAGES: UnusedStageRuleDto[] = [
  { id: 'normal', label: '정상', minDays: 0, color: '#10b981' },
  { id: 'warn', label: '주의', minDays: 30, color: '#f59e0b' },
  { id: 'long', label: '장기 미사용', minDays: 60, color: '#f97316' },
  { id: 'reclaim', label: '회수 요망', minDays: 90, color: '#ef4444' },
  { id: 'stale', label: '장기 방치', minDays: 180, color: '#991b1b' },
];

export const UnusedResourceSettingsPage: React.FC<Props> = ({ onBack }) => {
  const { notify } = useToast();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [syncBusy, setSyncBusy] = useState(false);

  const [policy, setPolicy] = useState<UnusedPolicyDto>({
    recseeBackfillDays: 180,
    apBackfillDays: 90,
    incrementalLookbackDays: 3,
    enableRecseeDb: true,
    enableApApi: true,
    enableStatAccumulate: true,
    autoSyncEnabled: true,
    autoSyncHour: 4,
    autoSyncMinute: 0,
    apBackfillSince: '',
    stages: DEFAULT_STAGES,
  });
  const [status, setStatus] = useState<UnusedSyncStatusResponse | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [p, st] = await Promise.all([api.getUnusedPolicy(), api.getUnusedStatus()]);
      setPolicy(p);
      setStatus(st);
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!status?.running) return;
    const id = window.setInterval(() => {
      api
        .getUnusedStatus()
        .then((next) => {
          setStatus(next);
          if (!next.running) {
            notify(next.lastSyncSummary || '미사용 자원 동기화가 완료되었습니다.', next.lastSyncStatus === 'ERROR' ? 'err' : 'ok');
          }
        })
        .catch(() => {});
    }, 2000);
    return () => window.clearInterval(id);
  }, [status?.running, notify]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const saved = await api.saveUnusedPolicy(policy);
      setPolicy(saved);
      notify('미사용 자원 정책이 저장되었습니다. 모든 화면에 즉시 반영됩니다.', 'ok');
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setSaving(false);
    }
  };

  const triggerSync = async (mode: 'INCREMENTAL' | 'FULL_BACKFILL') => {
    setSyncBusy(true);
    try {
      const next = await api.triggerUnusedSync({ mode });
      setStatus(next);
      notify(
        mode === 'FULL_BACKFILL'
          ? '전체 재스캔(녹취 180일 · AP 90일)을 시작했습니다.'
          : '빠른 증분 동기화(최근 3일)를 시작했습니다.',
        'info'
      );
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setSyncBusy(false);
    }
  };

  const updateStage = (idx: number, patch: Partial<UnusedStageRuleDto>) => {
    setPolicy((prev) => ({
      ...prev,
      stages: prev.stages.map((s, i) => (i === idx ? { ...s, ...patch } : s)),
    }));
  };

  const addStage = () => {
    const maxMin = policy.stages.reduce((acc, s) => Math.max(acc, s.minDays), 0);
    setPolicy((prev) => ({
      ...prev,
      stages: [
        ...prev.stages,
        {
          id: `custom_${Date.now().toString(36)}`,
          label: '신규 구간',
          minDays: Math.min(365, maxMin + 30),
          color: '#7c3aed',
        },
      ],
    }));
  };

  const removeStage = (idx: number) => {
    if (policy.stages.length <= 2) {
      notify('최소 2개 이상의 상태 구간이 필요합니다.', 'warn');
      return;
    }
    setPolicy((prev) => ({
      ...prev,
      stages: prev.stages.filter((_, i) => i !== idx),
    }));
  };

  const resetStages = () => {
    setPolicy((prev) => ({ ...prev, stages: DEFAULT_STAGES.map((s) => ({ ...s })) }));
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      <div className="sub-header">
        <div className="block-title-group">
          {onBack && (
            <button type="button" className="btn xs" onClick={onBack}>
              <ArrowLeft size={12} /> 포탈 관리
            </button>
          )}
          <span className="block-title">미사용 자원 설정</span>
          <span className="chip">ADMIN 전용</span>
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            type="button"
            className="btn sm"
            disabled={loading || saving || syncBusy || Boolean(status?.running)}
            onClick={() => void triggerSync('INCREMENTAL')}
          >
            <RefreshCw size={12} className={status?.running ? 'spin' : undefined} /> 빠른 동기화
          </button>
          <button
            type="button"
            className="btn sm"
            disabled={loading || saving || syncBusy || Boolean(status?.running)}
            onClick={() => void triggerSync('FULL_BACKFILL')}
          >
            <Database size={12} /> 전체 재스캔
          </button>
          <button type="button" className="btn sm primary" disabled={loading || saving} onClick={handleSave}>
            {saving ? <Loader2 size={12} className="spin" /> : <Save size={12} />} 설정 저장
          </button>
        </div>
      </div>

      <div className="portal-page-viewport is-scroll">
        <div style={{ maxWidth: 1080, width: '100%', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
          {status?.running && (
            <div className="card" style={{ borderColor: 'var(--primary)', background: 'var(--surface-alt)', padding: '12px 16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6, fontSize: 12.5 }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
                  <Loader2 size={14} className="spin" />
                  {status.progressMessage || '미사용 자원 동기화 진행 중...'}
                </span>
                <span className="mono" style={{ fontWeight: 700 }}>{status.progressPercent}%</span>
              </div>
              <div style={{ height: 6, borderRadius: 999, background: 'var(--border)', overflow: 'hidden' }}>
                <div
                  style={{
                    width: `${Math.max(4, Math.min(100, status.progressPercent))}%`,
                    height: '100%',
                    background: 'var(--primary)',
                    transition: 'width 0.3s ease',
                  }}
                />
              </div>
            </div>
          )}

          {/* 1. 상태 구간 수치 · 색상 설정 */}
          <div className="card">
            <div className="block-header" style={{ flexWrap: 'wrap', gap: 8 }}>
              <div className="block-title-group">
                <span className="block-title">미사용 일수 상태 구간 및 색상</span>
                <span className="chip">{policy.stages.length}단계</span>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className="btn xs" onClick={resetStages}>
                  <RotateCcw size={11} /> 기본값 복원
                </button>
                <button type="button" className="btn xs primary" onClick={addStage}>
                  <Plus size={11} /> 구간 추가
                </button>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {policy.stages.map((st, idx) => (
                <div
                  key={st.id}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '180px 130px 1fr 140px 36px',
                    gap: 10,
                    alignItems: 'center',
                    padding: '8px 10px',
                    borderRadius: 8,
                    border: '1px solid var(--border)',
                    background: 'var(--surface-alt)',
                  }}
                >
                  <input
                    className="input sm"
                    value={st.label}
                    onChange={(e) => updateStage(idx, { label: e.target.value })}
                    placeholder="상태 이름 (예: 주의)"
                  />

                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <input
                      type="number"
                      min={0}
                      max={3650}
                      className="input sm mono"
                      style={{ width: 76 }}
                      value={st.minDays}
                      disabled={idx === 0}
                      onChange={(e) => updateStage(idx, { minDays: Math.max(0, Number(e.target.value) || 0) })}
                    />
                    <span style={{ fontSize: 12, color: 'var(--muted)', whiteSpace: 'nowrap' }}>일 이상</span>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <input
                      type="color"
                      value={st.color}
                      onChange={(e) => updateStage(idx, { color: e.target.value })}
                      style={{
                        width: 28,
                        height: 26,
                        padding: 0,
                        border: '1px solid var(--border)',
                        borderRadius: 6,
                        background: 'transparent',
                        cursor: 'pointer',
                      }}
                      title="직접 색상 선택"
                    />
                    {COLOR_PRESETS.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => updateStage(idx, { color: hex })}
                        title={hex}
                        style={{
                          width: 18,
                          height: 18,
                          borderRadius: '50%',
                          background: hex,
                          border: st.color.toLowerCase() === hex ? '2px solid var(--text)' : '1px solid rgba(0,0,0,0.2)',
                          cursor: 'pointer',
                          padding: 0,
                        }}
                      />
                    ))}
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'center' }}>
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                        padding: '2px 9px',
                        borderRadius: 999,
                        fontSize: 11.5,
                        fontWeight: 700,
                        border: `1px solid color-mix(in srgb, ${st.color} 46%, transparent)`,
                        background: `color-mix(in srgb, ${st.color} 15%, transparent)`,
                        color: `color-mix(in srgb, ${st.color} 88%, var(--text))`,
                      }}
                    >
                      <span style={{ width: 6, height: 6, borderRadius: '50%', background: st.color }} />
                      {st.minDays >= policy.recseeBackfillDays ? `${st.minDays}일+` : `${st.minDays}일`} · {st.label}
                    </span>
                  </div>

                  <button
                    type="button"
                    className="btn xs danger"
                    disabled={idx === 0 || policy.stages.length <= 2}
                    onClick={() => removeStage(idx)}
                    title="구간 삭제"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* 2. 수집 소스 및 자동 갱신 스케줄 */}
          <div className="card">
            <div className="block-header">
              <div className="block-title-group">
                <Clock size={14} />
                <span className="block-title">수집 기간 · 소스 및 자동 동기화</span>
              </div>
              {status && (
                <div style={{ display: 'flex', gap: 6 }}>
                  <span className={`pill ${status.recseeDbConfigured ? 'ok' : 'warn'}`}>
                    <span className="dot" /> Recsee DB {status.recseeDbConfigured ? '연결 구성됨' : '미설정'}
                  </span>
                  <span className={`pill ${status.apConfigured ? 'ok' : 'warn'}`}>
                    <span className="dot" /> AP API {status.apConfigured ? '연결 구성됨' : '미설정'}
                  </span>
                </div>
              )}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12, marginBottom: 12 }}>
              <div>
                <label className="field-label">녹취 DB 최대 조회/상한 일수 (일+)</label>
                <input
                  type="number"
                  min={30}
                  max={365}
                  className="input sm mono"
                  value={policy.recseeBackfillDays}
                  onChange={(e) => setPolicy((p) => ({ ...p, recseeBackfillDays: Number(e.target.value) || 180 }))}
                />
              </div>
              <div>
                <label className="field-label">AP 로그인 최초 백필 일수</label>
                <input
                  type="number"
                  min={30}
                  max={180}
                  className="input sm mono"
                  value={policy.apBackfillDays}
                  onChange={(e) => setPolicy((p) => ({ ...p, apBackfillDays: Number(e.target.value) || 90 }))}
                />
              </div>
              <div>
                <label className="field-label">매일 증분 동기화 범위 (일)</label>
                <input
                  type="number"
                  min={1}
                  max={30}
                  className="input sm mono"
                  value={policy.incrementalLookbackDays}
                  onChange={(e) => setPolicy((p) => ({ ...p, incrementalLookbackDays: Number(e.target.value) || 3 }))}
                />
              </div>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'center', padding: '10px 12px', borderRadius: 8, background: 'var(--surface-alt)', border: '1px solid var(--border)' }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={policy.enableRecseeDb}
                  onChange={(e) => setPolicy((p) => ({ ...p, enableRecseeDb: e.target.checked }))}
                />
                Recsee DB (내선·녹취)
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={policy.enableApApi}
                  onChange={(e) => setPolicy((p) => ({ ...p, enableApApi: e.target.checked }))}
                />
                AP 로그인 API
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={policy.enableStatAccumulate}
                  onChange={(e) => setPolicy((p) => ({ ...p, enableStatAccumulate: e.target.checked }))}
                />
                Stat Server 당일 활동 누적
              </label>

              <div style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={policy.autoSyncEnabled}
                    onChange={(e) => setPolicy((p) => ({ ...p, autoSyncEnabled: e.target.checked }))}
                  />
                  매일 자동 갱신
                </label>
                <input
                  type="number"
                  min={0}
                  max={23}
                  className="input sm mono"
                  style={{ width: 58 }}
                  disabled={!policy.autoSyncEnabled}
                  value={policy.autoSyncHour}
                  onChange={(e) => setPolicy((p) => ({ ...p, autoSyncHour: Math.max(0, Math.min(23, Number(e.target.value) || 0)) }))}
                />
                <span style={{ fontSize: 12 }}>시</span>
                <input
                  type="number"
                  min={0}
                  max={59}
                  className="input sm mono"
                  style={{ width: 58 }}
                  disabled={!policy.autoSyncEnabled}
                  value={policy.autoSyncMinute}
                  onChange={(e) => setPolicy((p) => ({ ...p, autoSyncMinute: Math.max(0, Math.min(59, Number(e.target.value) || 0)) }))}
                />
                <span style={{ fontSize: 12 }}>분</span>
              </div>
            </div>
          </div>

          {/* 3. 최근 동기화 실행 이력 */}
          <div className="card">
            <div className="block-header">
              <span className="block-title">최근 동기화 이력</span>
              {status?.lastSyncAt && (
                <span className="mono" style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                  마지막 완료: {status.lastSyncAt}
                </span>
              )}
            </div>
            {!status || status.recentRuns.length === 0 ? (
              <div style={{ padding: 18, textAlign: 'center', fontSize: 12.5, color: 'var(--muted)' }}>
                실행된 동기화 이력이 없습니다.
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th style={{ width: 145 }}>시작 시각</th>
                      <th style={{ width: 110 }}>방식</th>
                      <th style={{ width: 80 }}>상태</th>
                      <th style={{ width: 90 }}>실행자</th>
                      <th style={{ width: 90 }}>총 자원</th>
                      <th>요약</th>
                    </tr>
                  </thead>
                  <tbody>
                    {status.recentRuns.map((r) => (
                      <tr key={r.id}>
                        <td className="mono" style={{ fontSize: 11.5 }}>{r.startedAt}</td>
                        <td className="mono" style={{ fontSize: 11.5 }}>{r.syncMode}</td>
                        <td>
                          <span className={`pill ${r.status === 'SUCCESS' ? 'ok' : r.status === 'RUNNING' ? 'neutral' : 'warn'}`}>
                            {r.status}
                          </span>
                        </td>
                        <td style={{ fontSize: 12 }}>{r.triggeredBy}</td>
                        <td className="mono" style={{ fontSize: 12 }}>{r.totalResources}</td>
                        <td style={{ fontSize: 12, color: 'var(--muted)' }}>{r.summary || '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
