import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Ban,
  Check,
  Clock,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { useToast } from '../components/Toast';
import {
  TempGrantUserOptionDto,
  TempPermissionAdminListResponse,
  TempPermissionRequestDto,
} from '../types/portal';

interface Props {
  onChanged?: () => void;
}

function formatPresetMinutes(m: number): string {
  if (m >= 60 && m % 60 === 0) return `${m / 60}시간`;
  return `${m}분`;
}

function formatCountdown(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export const AdminRequestsPage: React.FC<Props> = ({ onChanged }) => {
  const { notify } = useToast();

  const [data, setData] = useState<TempPermissionAdminListResponse | null>(null);
  const [loadedAtMs, setLoadedAtMs] = useState<number>(() => Date.now());
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);

  // Per-row approval duration & note state for PENDING rows
  const [approveMinsById, setApproveMinsById] = useState<Record<number, number>>({});
  const [reviewNoteById, setReviewNoteById] = useState<Record<number, string>>({});

  // Per-row active grant modification state
  const [editingActiveId, setEditingActiveId] = useState<number | null>(null);
  const [editActiveMins, setEditActiveMins] = useState<number>(30);
  const [editActiveMode, setEditActiveMode] = useState<'SET_FROM_NOW' | 'EXTEND'>('SET_FROM_NOW');
  const [editActiveNote, setEditActiveNote] = useState<string>('');

  // History filter
  const [historyFilter, setHistoryFilter] = useState<string>('ALL');

  // Preset editor modal
  const [presetModalOpen, setPresetModalOpen] = useState(false);
  const [presetDraft, setPresetDraft] = useState<number[]>([10, 30, 120]);
  const [presetInput, setPresetInput] = useState('');
  const [savingPresets, setSavingPresets] = useState(false);

  // Direct grant modal
  const [directModalOpen, setDirectModalOpen] = useState(false);
  const [directUsername, setDirectUsername] = useState('');
  const [directCustomer, setDirectCustomer] = useState('');
  const [directMinutes, setDirectMinutes] = useState<number>(30);
  const [directReason, setDirectReason] = useState('');
  const [directBusy, setDirectBusy] = useState(false);

  const presets = useMemo(
    () => (data?.durationPresets && data.durationPresets.length > 0 ? data.durationPresets : [10, 30, 120]),
    [data]
  );

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.listTempPermRequests();
      setData(res);
      setLoadedAtMs(Date.now());
      setNowMs(Date.now());
      onChanged?.();
    } catch (e: any) {
      notify(e.message || '임시 권한 요청 목록을 불러오지 못했습니다.', 'err');
    } finally {
      setLoading(false);
    }
  }, [notify, onChanged]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // Live 1s countdown clock for active grants
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Periodic background refresh every 20s so new incoming requests appear automatically
  useEffect(() => {
    const id = window.setInterval(() => {
      loadAll();
    }, 20000);
    return () => window.clearInterval(id);
  }, [loadAll]);

  const computeRemainingSec = (item: TempPermissionRequestDto): number => {
    if (item.status !== 'ACTIVE') return 0;
    const elapsedSec = Math.floor((nowMs - loadedAtMs) / 1000);
    return Math.max(0, (item.remainingSeconds || 0) - elapsedSec);
  };

  const pendingItems = useMemo(
    () => (data?.items || []).filter((r) => r.status === 'PENDING'),
    [data]
  );

  const activeItems = useMemo(
    () => (data?.items || []).filter((r) => r.status === 'ACTIVE' && computeRemainingSec(r) > 0),
    [data, nowMs, loadedAtMs]
  );

  const historyItems = useMemo(() => {
    const base = (data?.items || []).filter(
      (r) => r.status !== 'PENDING' && !(r.status === 'ACTIVE' && computeRemainingSec(r) > 0)
    );
    if (historyFilter === 'ALL') return base;
    return base.filter((r) => r.status === historyFilter);
  }, [data, historyFilter, nowMs, loadedAtMs]);

  const getApproveMinutes = (item: TempPermissionRequestDto) =>
    approveMinsById[item.id] ?? item.requestedMinutes ?? presets[0] ?? 30;

  const handleApprove = async (item: TempPermissionRequestDto) => {
    const mins = Math.max(1, Math.min(1440, Math.floor(getApproveMinutes(item) || 30)));
    setBusyId(item.id);
    try {
      await api.approveTempPermRequest(item.id, {
        durationMinutes: mins,
        reviewNote: (reviewNoteById[item.id] || '').trim(),
      });
      notify(
        `'${item.requesterUsername}' (${item.customerName}) 임시 수정 권한 ${formatPresetMinutes(mins)} 승인 완료`,
        'ok'
      );
      await loadAll();
    } catch (e: any) {
      notify(e.message || '승인 실패', 'err');
    } finally {
      setBusyId(null);
    }
  };

  const handleReject = async (item: TempPermissionRequestDto) => {
    setBusyId(item.id);
    try {
      await api.rejectTempPermRequest(item.id, (reviewNoteById[item.id] || '').trim());
      notify(`'${item.requesterUsername}' 요청을 반려했습니다.`, 'info');
      await loadAll();
    } catch (e: any) {
      notify(e.message || '반려 실패', 'err');
    } finally {
      setBusyId(null);
    }
  };

  const handleModifyActiveDuration = async (item: TempPermissionRequestDto, overrideMins?: number) => {
    const mins = Math.max(1, Math.min(1440, Math.floor(overrideMins ?? editActiveMins)));
    setBusyId(item.id);
    try {
      await api.modifyTempPermDuration(item.id, {
        durationMinutes: mins,
        mode: overrideMins !== undefined ? 'SET_FROM_NOW' : editActiveMode,
        reviewNote: editActiveNote.trim(),
      });
      setEditingActiveId(null);
      setEditActiveNote('');
      notify(
        `'${item.requesterUsername}' 임시 권한 시간을 ${
          overrideMins === undefined && editActiveMode === 'EXTEND'
            ? `+${formatPresetMinutes(mins)} 연장`
            : `${formatPresetMinutes(mins)}으로 수정`
        }했습니다.`,
        'ok'
      );
      await loadAll();
    } catch (e: any) {
      notify(e.message || '시간 수정 실패', 'err');
    } finally {
      setBusyId(null);
    }
  };

  const handleRevoke = async (item: TempPermissionRequestDto) => {
    setBusyId(item.id);
    try {
      await api.revokeTempPermRequest(item.id, '관리자 즉시 회수');
      notify(`'${item.requesterUsername}' 임시 권한을 즉시 회수했습니다.`, 'warn');
      await loadAll();
    } catch (e: any) {
      notify(e.message || '권한 회수 실패', 'err');
    } finally {
      setBusyId(null);
    }
  };

  const openPresetModal = () => {
    setPresetDraft([...presets]);
    setPresetInput('');
    setPresetModalOpen(true);
  };

  const handleAddPresetMinute = () => {
    const num = parseInt(presetInput.trim(), 10);
    if (!Number.isFinite(num) || num < 1 || num > 1440) {
      return notify('1 ~ 1440 사이의 분(minute)을 입력하세요.', 'warn');
    }
    if (!presetDraft.includes(num)) {
      setPresetDraft((prev) => [...prev, num].sort((a, b) => a - b));
    }
    setPresetInput('');
  };

  const handleSavePresets = async () => {
    if (presetDraft.length === 0) {
      return notify('최소 1개 이상의 프리셋 시간을 추가하세요.', 'warn');
    }
    setSavingPresets(true);
    try {
      await api.updateTempPermPresets(presetDraft);
      setPresetModalOpen(false);
      notify('임시 권한 시간 프리셋이 저장되었습니다.', 'ok');
      await loadAll();
    } catch (e: any) {
      notify(e.message || '프리셋 저장 실패', 'err');
    } finally {
      setSavingPresets(false);
    }
  };

  const openDirectGrantModal = () => {
    const users = data?.users || [];
    const staffUsers = users.filter((u) => u.centerScoped || u.role === 'STAFF');
    const firstUser: TempGrantUserOptionDto | undefined = staffUsers[0] || users[0];
    setDirectUsername(firstUser?.username || '');
    const isScoped = Boolean(firstUser?.centerScoped || firstUser?.role === 'STAFF' || firstUser?.restrictToAssigned);
    const firstCust =
      (isScoped ? firstUser?.assignedCustomers?.[0] : undefined) ||
      (!isScoped ? data?.customers?.[0] : '') ||
      '';
    setDirectCustomer(firstCust);
    setDirectMinutes(presets.includes(30) ? 30 : presets[0] || 30);
    setDirectReason('');
    setDirectModalOpen(true);
  };

  const selectedDirectUser = useMemo(
    () => (data?.users || []).find((u) => u.username === directUsername) || null,
    [data, directUsername]
  );

  const directAvailableCustomers = useMemo(() => {
    if (!selectedDirectUser) return data?.customers || [];
    if (
      selectedDirectUser.centerScoped ||
      selectedDirectUser.role === 'STAFF' ||
      selectedDirectUser.restrictToAssigned
    ) {
      return selectedDirectUser.assignedCustomers || [];
    }
    return data?.customers || [];
  }, [selectedDirectUser, data]);

  const handleDirectGrantSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!directUsername || !directCustomer) {
      return notify('대상 계정과 센터를 선택하세요.', 'warn');
    }
    setDirectBusy(true);
    try {
      await api.directGrantTempPerm({
        targetUsername: directUsername,
        customerName: directCustomer,
        durationMinutes: Math.max(1, Math.min(1440, Math.floor(directMinutes || 30))),
        reason: directReason.trim(),
      });
      setDirectModalOpen(false);
      notify(
        `'${directUsername}' (${directCustomer})에게 ${formatPresetMinutes(directMinutes)} 임시 수정 권한을 부여했습니다.`,
        'ok'
      );
      await loadAll();
    } catch (e: any) {
      notify(e.message || '권한 부여 실패', 'err');
    } finally {
      setDirectBusy(false);
    }
  };

  const renderStatusPill = (item: TempPermissionRequestDto) => {
    const st = item.status === 'ACTIVE' && computeRemainingSec(item) <= 0 ? 'EXPIRED' : item.status;
    switch (st) {
      case 'PENDING':
        return <span className="pill warn">대기 중</span>;
      case 'ACTIVE':
        return <span className="pill ok">활성</span>;
      case 'REJECTED':
        return <span className="pill err">반려</span>;
      case 'REVOKED':
        return <span className="pill err">회수됨</span>;
      case 'CANCELLED':
        return <span className="pill neutral">요청 취소</span>;
      case 'EXPIRED':
      default:
        return <span className="pill neutral">만료됨</span>;
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      <div className="sub-header">
        <div className="block-title-group">
          <span className="block-accent" />
          <span className="block-title">임시 권한 요청 관리</span>
          <span className={`pill ${pendingItems.length > 0 ? 'warn' : 'neutral'}`}>
            대기 {pendingItems.length}건
          </span>
          <span className={`pill ${activeItems.length > 0 ? 'ok' : 'neutral'}`}>
            활성 {activeItems.length}건
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button type="button" className="btn sm" onClick={openPresetModal}>
            <Settings size={12} /> 시간 프리셋 ({presets.map(formatPresetMinutes).join(' / ')})
          </button>
          <button type="button" className="btn sm primary" onClick={openDirectGrantModal}>
            <KeyRound size={12} /> 직접 권한 부여
          </button>
          <button type="button" className="btn sm" disabled={loading} onClick={loadAll}>
            <RefreshCw size={12} className={loading ? 'spin' : ''} /> 새로고침
          </button>
        </div>
      </div>

      <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: 12, display: 'flex', flexDirection: 'column', gap: 12 }}>
        {/* 1. Pending Requests */}
        <div className="card">
          <div className="block-header">
            <div className="block-title-group">
              <span className="block-accent warn" />
              <span className="block-title">승인 대기 중인 요청 ({pendingItems.length})</span>
            </div>
            <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>
              허용 수정 범위 고정: First Name · User Name
            </span>
          </div>

          {pendingItems.length === 0 ? (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--muted)', fontSize: 12.5 }}>
              현재 승인 대기 중인 임시 수정 권한 요청이 없습니다.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {pendingItems.map((item) => {
                const chosenMins = getApproveMinutes(item);
                const isBusy = busyId === item.id;
                return (
                  <div key={item.id} className="temp-req-card is-pending">
                    <div className="temp-req-card-main">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <span className="mono" style={{ fontWeight: 700, fontSize: 13 }}>
                          #{item.id}
                        </span>
                        <span style={{ fontWeight: 700, fontSize: 13 }}>
                          {item.requesterDisplayName || item.requesterUsername}
                          <span className="mono" style={{ color: 'var(--muted)', fontWeight: 500, marginLeft: 4 }}>
                            ({item.requesterUsername})
                          </span>
                        </span>
                        <span className="chip">{item.customerName}</span>
                        <span className="pill ok" style={{ fontSize: 10.5 }}>First · User Name</span>
                        <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                          희망 {formatPresetMinutes(item.requestedMinutes)} · 요청: {item.createdAt}
                        </span>
                      </div>

                      <div className="temp-req-reason">
                        사유: {item.reason || '(사유 없음)'}
                      </div>
                    </div>

                    <div className="temp-req-controls">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                        <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--muted)' }}>부여 시간:</span>
                        {presets.map((m) => (
                          <button
                            key={m}
                            type="button"
                            className={`btn xs ${chosenMins === m ? 'primary' : ''}`}
                            disabled={isBusy}
                            onClick={() => setApproveMinsById((p) => ({ ...p, [item.id]: m }))}
                          >
                            {formatPresetMinutes(m)}
                          </button>
                        ))}
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                          <input
                            type="number"
                            min={1}
                            max={1440}
                            className="input sm mono"
                            style={{ width: 62 }}
                            value={chosenMins}
                            onChange={(e) => {
                              const v = parseInt(e.target.value, 10);
                              setApproveMinsById((p) => ({
                                ...p,
                                [item.id]: Number.isFinite(v) ? v : 1,
                              }));
                            }}
                          />
                          <span style={{ fontSize: 11, color: 'var(--muted)' }}>분</span>
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <input
                          className="input sm"
                          style={{ width: 170 }}
                          value={reviewNoteById[item.id] || ''}
                          onChange={(e) =>
                            setReviewNoteById((p) => ({ ...p, [item.id]: e.target.value }))
                          }
                          placeholder="승인/반려 메모 (선택)"
                        />
                        <button
                          type="button"
                          className="btn sm primary"
                          disabled={isBusy}
                          onClick={() => handleApprove(item)}
                        >
                          {isBusy ? <Loader2 size={12} className="spin" /> : <Check size={12} />}
                          승인 ({formatPresetMinutes(chosenMins)})
                        </button>
                        <button
                          type="button"
                          className="btn sm danger"
                          disabled={isBusy}
                          onClick={() => handleReject(item)}
                        >
                          <Ban size={12} /> 반려
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 2. Active Temporary Grants (Live countdown + anytime modification / revoke) */}
        <div className="card">
          <div className="block-header">
            <div className="block-title-group">
              <span className="block-accent oxe" />
              <span className="block-title">현재 활성화된 임시 권한 ({activeItems.length})</span>
            </div>
            <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>
              부여된 시간은 활성 상태에서도 언제든지 변경하거나 즉시 회수할 수 있습니다.
            </span>
          </div>

          {activeItems.length === 0 ? (
            <div style={{ padding: 20, textAlign: 'center', color: 'var(--muted)', fontSize: 12.5 }}>
              현재 활성 상태인 임시 권한이 없습니다.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {activeItems.map((item) => {
                const remSec = computeRemainingSec(item);
                const isEditing = editingActiveId === item.id;
                const isBusy = busyId === item.id;
                return (
                  <div key={item.id} className="temp-req-card is-active">
                    <div className="temp-req-card-main">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <span className="pill ok" style={{ gap: 4 }}>
                          <Clock size={11} />
                          <span className="mono">{formatCountdown(remSec)}</span>
                        </span>
                        <span style={{ fontWeight: 700, fontSize: 13 }}>
                          {item.requesterDisplayName || item.requesterUsername}
                          <span className="mono" style={{ color: 'var(--muted)', fontWeight: 500, marginLeft: 4 }}>
                            ({item.requesterUsername})
                          </span>
                        </span>
                        <span className="chip">{item.customerName}</span>
                        <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                          부여: {item.grantedMinutes ? formatPresetMinutes(item.grantedMinutes) : '-'} · 만료: {item.expiresAt} · 승인자: {item.reviewedBy || '-'}
                        </span>
                      </div>
                      <div className="temp-req-reason">
                        사유: {item.reason || '(직접 부여)'}
                        {item.reviewNote ? ` · 메모: ${item.reviewNote}` : ''}
                      </div>
                    </div>

                    <div className="temp-req-controls">
                      {!isEditing ? (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                          {presets.map((m) => (
                            <button
                              key={m}
                              type="button"
                              className="btn xs"
                              disabled={isBusy}
                              onClick={() => handleModifyActiveDuration(item, m)}
                              title={`지금부터 ${formatPresetMinutes(m)}으로 유효시간 재설정`}
                            >
                              {formatPresetMinutes(m)}으로 변경
                            </button>
                          ))}
                          <button
                            type="button"
                            className="btn xs primary"
                            disabled={isBusy}
                            onClick={() => {
                              setEditingActiveId(item.id);
                              setEditActiveMins(item.grantedMinutes || presets[0] || 30);
                              setEditActiveMode('SET_FROM_NOW');
                              setEditActiveNote(item.reviewNote || '');
                            }}
                          >
                            직접 시간 수정
                          </button>
                          <button
                            type="button"
                            className="btn xs danger"
                            disabled={isBusy}
                            onClick={() => handleRevoke(item)}
                          >
                            즉시 회수
                          </button>
                        </div>
                      ) : (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <select
                            className="select sm"
                            style={{ width: 138 }}
                            value={editActiveMode}
                            onChange={(e) => setEditActiveMode(e.target.value as 'SET_FROM_NOW' | 'EXTEND')}
                          >
                            <option value="SET_FROM_NOW">지금부터 재설정</option>
                            <option value="EXTEND">기존 만료시간 연장 (+)</option>
                          </select>
                          <input
                            type="number"
                            min={1}
                            max={1440}
                            className="input sm mono"
                            style={{ width: 68 }}
                            value={editActiveMins}
                            onChange={(e) => setEditActiveMins(parseInt(e.target.value, 10) || 1)}
                          />
                          <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>분</span>
                          <input
                            className="input sm"
                            style={{ width: 150 }}
                            value={editActiveNote}
                            onChange={(e) => setEditActiveNote(e.target.value)}
                            placeholder="수정 메모"
                          />
                          <button
                            type="button"
                            className="btn xs primary"
                            disabled={isBusy}
                            onClick={() => handleModifyActiveDuration(item)}
                          >
                            적용
                          </button>
                          <button
                            type="button"
                            className="btn xs"
                            disabled={isBusy}
                            onClick={() => setEditingActiveId(null)}
                          >
                            취소
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 3. History Table */}
        <div className="card" style={{ flex: '0 1 auto', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
          <div className="block-header">
            <div className="block-title-group">
              <span className="block-accent" />
              <span className="block-title">처리 이력 ({historyItems.length})</span>
            </div>
            <div className="segmented">
              {[
                ['ALL', '전체'],
                ['EXPIRED', '만료됨'],
                ['REJECTED', '반려'],
                ['REVOKED', '회수됨'],
                ['CANCELLED', '요청 취소'],
              ].map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  className={`segmented-btn ${historyFilter === k ? 'active' : ''}`}
                  onClick={() => setHistoryFilter(k)}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          <div className="table-wrap" style={{ maxHeight: 460 }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th style={{ width: 54 }}>ID</th>
                  <th style={{ width: 88 }}>상태</th>
                  <th>요청 계정</th>
                  <th>센터</th>
                  <th>사유</th>
                  <th>부여/희망 시간</th>
                  <th>처리자 · 메모</th>
                  <th>요청 / 만료 시각</th>
                </tr>
              </thead>
              <tbody>
                {historyItems.length === 0 ? (
                  <tr>
                    <td colSpan={8} style={{ textAlign: 'center', padding: 24, color: 'var(--muted)' }}>
                      이력이 없습니다.
                    </td>
                  </tr>
                ) : (
                  historyItems.map((item) => (
                    <tr key={item.id}>
                      <td className="mono">{item.id}</td>
                      <td>{renderStatusPill(item)}</td>
                      <td>
                        <strong>{item.requesterDisplayName || item.requesterUsername}</strong>{' '}
                        <span className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>
                          ({item.requesterUsername})
                        </span>
                      </td>
                      <td><span className="chip">{item.customerName}</span></td>
                      <td style={{ fontSize: 12 }}>{item.reason}</td>
                      <td className="mono" style={{ fontSize: 11.5 }}>
                        {item.grantedMinutes
                          ? `${formatPresetMinutes(item.grantedMinutes)} 부여`
                          : `${formatPresetMinutes(item.requestedMinutes)} 희망`}
                      </td>
                      <td style={{ fontSize: 11.5 }}>
                        <span className="mono" style={{ fontWeight: 600 }}>{item.reviewedBy || '-'}</span>
                        {item.reviewNote ? ` · ${item.reviewNote}` : ''}
                      </td>
                      <td className="mono" style={{ fontSize: 11 }}>
                        <div>요청: {item.createdAt}</div>
                        {item.expiresAt && <div>만료: {item.expiresAt}</div>}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Modal 1: Preset Duration Configuration */}
      {presetModalOpen && (
        <div className="modal-backdrop" onClick={() => !savingPresets && setPresetModalOpen(false)}>
          <div className="modal-card" style={{ width: 460 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Settings size={15} style={{ color: 'var(--primary)' }} />
                <span style={{ fontWeight: 700, fontSize: 13.5 }}>임시 권한 부여 시간 프리셋 설정</span>
              </div>
              <button
                type="button"
                className="btn xs"
                disabled={savingPresets}
                onClick={() => setPresetModalOpen(false)}
              >
                <X size={12} /> 닫기
              </button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                승인/요청 시 빠르게 선택할 시간 버튼(분 단위)을 추가하거나 제거할 수 있습니다. (1~1440분)
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {presetDraft.map((m) => (
                  <span key={m} className="chip" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 9px' }}>
                    <strong>{formatPresetMinutes(m)}</strong>
                    <span className="mono" style={{ fontSize: 10.5, color: 'var(--muted)' }}>({m}m)</span>
                    {presetDraft.length > 1 && (
                      <button
                        type="button"
                        style={{
                          border: 'none',
                          background: 'transparent',
                          cursor: 'pointer',
                          padding: 0,
                          color: 'var(--muted)',
                          display: 'inline-flex',
                        }}
                        onClick={() => setPresetDraft((prev) => prev.filter((x) => x !== m))}
                        title="삭제"
                      >
                        <X size={12} />
                      </button>
                    )}
                  </span>
                ))}
              </div>

              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input
                  type="number"
                  min={1}
                  max={1440}
                  className="input sm mono"
                  value={presetInput}
                  onChange={(e) => setPresetInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddPresetMinute();
                    }
                  }}
                  placeholder="추가할 분 (예: 60)"
                />
                <button type="button" className="btn sm" onClick={handleAddPresetMinute}>
                  <Plus size={12} /> 추가
                </button>
                <button
                  type="button"
                  className="btn sm"
                  onClick={() => setPresetDraft([10, 30, 120])}
                  title="기본값(10분, 30분, 2시간) 복원"
                >
                  <RotateCcw size={12} /> 기본값
                </button>
              </div>
            </div>
            <div className="modal-footer">
              <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                저장 즉시 요청/승인 화면에 반영됩니다.
              </span>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="btn sm"
                  disabled={savingPresets}
                  onClick={() => setPresetModalOpen(false)}
                >
                  취소
                </button>
                <button
                  type="button"
                  className="btn sm primary"
                  disabled={savingPresets}
                  onClick={handleSavePresets}
                >
                  {savingPresets ? '저장 중...' : '프리셋 저장'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal 2: Direct Grant Modal */}
      {directModalOpen && (
        <div className="modal-backdrop" onClick={() => !directBusy && setDirectModalOpen(false)}>
          <div className="modal-card" style={{ width: 500 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <ShieldCheck size={15} style={{ color: 'var(--oxe)' }} />
                <span style={{ fontWeight: 700, fontSize: 13.5 }}>임시 수정 권한 직접 부여</span>
              </div>
              <button
                type="button"
                className="btn xs"
                disabled={directBusy}
                onClick={() => setDirectModalOpen(false)}
              >
                <X size={12} /> 닫기
              </button>
            </div>
            <form onSubmit={handleDirectGrantSubmit}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                  요청 접수 없이도 지정 계정에 소속 센터의 Person First Name · User Name 임시 수정 권한을 즉시 부여합니다.
                </div>

                <div>
                  <label className="field-label">대상 계정 *</label>
                  <select
                    className="select"
                    value={directUsername}
                    onChange={(e) => {
                      const uname = e.target.value;
                      setDirectUsername(uname);
                      const picked = (data?.users || []).find((u) => u.username === uname);
                      if (picked) {
                        const isScoped = Boolean(
                          picked.centerScoped || picked.role === 'STAFF' || picked.restrictToAssigned
                        );
                        const cands = isScoped ? picked.assignedCustomers || [] : data?.customers || [];
                        setDirectCustomer(cands[0] || '');
                      }
                    }}
                  >
                    {(data?.users || []).map((u) => {
                      const affLabel =
                        u.role === 'ADMIN'
                          ? '시스템 관리자'
                          : u.affiliationMajorName && u.affiliationSubName
                            ? `${u.affiliationMajorName} · ${u.affiliationSubName}`
                            : u.role;
                      const showCenter = Boolean(u.centerScoped && u.assignedCustomers?.length);
                      return (
                        <option key={u.username} value={u.username}>
                          {u.displayName || u.username} ({u.username}) · {affLabel}
                          {showCenter ? ` [${u.assignedCustomers.join(', ')}]` : ''}
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div>
                  <label className="field-label">대상 센터 *</label>
                  <select
                    className="select"
                    value={directCustomer}
                    onChange={(e) => setDirectCustomer(e.target.value)}
                  >
                    {directAvailableCustomers.length === 0 ? (
                      <option value="">소속 센터가 지정되지 않았습니다</option>
                    ) : (
                      directAvailableCustomers.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))
                    )}
                  </select>
                </div>

                <div>
                  <label className="field-label">유효 시간 선택 *</label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    {presets.map((m) => (
                      <button
                        key={m}
                        type="button"
                        className={`btn sm ${directMinutes === m ? 'primary' : ''}`}
                        onClick={() => setDirectMinutes(m)}
                      >
                        <Clock size={12} /> {formatPresetMinutes(m)}
                      </button>
                    ))}
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <input
                        type="number"
                        min={1}
                        max={1440}
                        className="input sm mono"
                        style={{ width: 68 }}
                        value={directMinutes}
                        onChange={(e) => setDirectMinutes(parseInt(e.target.value, 10) || 1)}
                      />
                      <span style={{ fontSize: 12, color: 'var(--muted)' }}>분</span>
                    </div>
                  </div>
                </div>

                <div>
                  <label className="field-label">사유 / 메모 (선택)</label>
                  <input
                    className="input"
                    value={directReason}
                    onChange={(e) => setDirectReason(e.target.value)}
                    placeholder="예: 긴급 상담사 이름 정정 작업 지원"
                  />
                </div>
              </div>
              <div className="modal-footer">
                <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                  허용 수정 범위: First Name, User Name
                </span>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className="btn sm"
                    disabled={directBusy}
                    onClick={() => setDirectModalOpen(false)}
                  >
                    취소
                  </button>
                  <button
                    type="submit"
                    className="btn sm primary"
                    disabled={directBusy || !directUsername || !directCustomer}
                  >
                    {directBusy ? <Loader2 size={12} className="spin" /> : <UserCheck size={12} />}
                    즉시 권한 부여 ({formatPresetMinutes(directMinutes)})
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
