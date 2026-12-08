import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Edit3,
  ExternalLink,
  Globe,
  KeyRound,
  Link2,
  Loader2,
  PlugZap,
  Plus,
  RefreshCw,
  Save,
  Search,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { SegmentedTabs } from '../components/SegmentedTabs';
import { useToast } from '../components/Toast';
import {
  ApCenterOptionDto,
  ApOverrideDto,
  ApRegistryEntryDto,
  ApRegistryResponse,
  ApTestResponse,
} from '../types/portal';
import { openExternalUrl } from '../utils/externalLinks';

interface Props {
  onBack?: () => void;
}

type ApFilterTab = 'all' | 'shared' | 'special' | 'unmapped';

interface EditFormState {
  isNew: boolean;
  originalWebUrl: string;
  webUrl: string;
  apiBaseUrl: string;
  label: string;
  enabled: boolean;
  useCustomAuth: boolean;
  username: string;
  password: string;
  clearPassword: boolean;
  hasPassword: boolean;
  notes: string;
  centers: string[];
  syncDialPlan: boolean;
}

export const ApAdminPage: React.FC<Props> = ({ onBack }) => {
  const { notify } = useToast();

  const [loading, setLoading] = useState(true);
  const [registry, setRegistry] = useState<ApRegistryResponse | null>(null);
  const [filterTab, setFilterTab] = useState<ApFilterTab>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Row quick test state
  const [rowTestingUrl, setRowTestingUrl] = useState('');
  const [rowTestResults, setRowTestResults] = useState<Record<string, { ok: boolean; text: string }>>({});

  // Global AP settings state
  const [globalModalOpen, setGlobalModalOpen] = useState(false);
  const [globalSaving, setGlobalSaving] = useState(false);
  const [apEnabled, setApEnabled] = useState(true);
  const [apDefaultUsername, setApDefaultUsername] = useState('UP001');
  const [apDefaultPassword, setApDefaultPassword] = useState('');
  const [apSecondaryPassword, setApSecondaryPassword] = useState('');
  const [hasApDefaultPw, setHasApDefaultPw] = useState(false);
  const [hasApSecondaryPw, setHasApSecondaryPw] = useState(false);
  const [apAutoRotate, setApAutoRotate] = useState(true);
  const [apTrustSsl, setApTrustSsl] = useState(true);
  const [apDnFallback, setApDnFallback] = useState('00000');
  const [apRotatedCount, setApRotatedCount] = useState(0);
  const [apLegacyOverrides, setApLegacyOverrides] = useState<ApOverrideDto[]>([]);

  // Register / Edit AP modal state
  const [editForm, setEditForm] = useState<EditFormState | null>(null);
  const [centerSearch, setCenterSearch] = useState('');
  const [showAdvancedFields, setShowAdvancedFields] = useState(false);
  const [savingEntry, setSavingEntry] = useState(false);
  const [modalTestBusy, setModalTestBusy] = useState(false);
  const [modalTestRes, setModalTestRes] = useState<ApTestResponse | null>(null);

  // Quick attach unmapped center to existing AP modal
  const [attachCenter, setAttachCenter] = useState<ApCenterOptionDto | null>(null);
  const [attachSearch, setAttachSearch] = useState('');
  const [attachBusy, setAttachBusy] = useState(false);

  // Delete confirm modal
  const [deleteTarget, setDeleteTarget] = useState<ApRegistryEntryDto | null>(null);
  const [deleteClearDialPlan, setDeleteClearDialPlan] = useState(true);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [reg, settings] = await Promise.all([api.getApRegistry(), api.getSettings()]);
      setRegistry(reg);
      if (settings.ap) {
        setApEnabled(settings.ap.enabled !== false);
        setApDefaultUsername(settings.ap.defaultUsername || 'UP001');
        setHasApDefaultPw(Boolean(settings.ap.hasDefaultPassword));
        setHasApSecondaryPw(Boolean(settings.ap.hasSecondaryPassword));
        setApAutoRotate(settings.ap.autoRotatePassword !== false);
        setApTrustSsl(settings.ap.trustSelfSigned !== false);
        setApDnFallback(settings.ap.defaultDnFallback || '00000');
        setApRotatedCount(settings.ap.rotatedCount || 0);
        setApLegacyOverrides(Array.isArray(settings.ap.overrides) ? settings.ap.overrides : []);
      }
    } catch (e: any) {
      notify(e.message || 'AP 목록 조회 실패', 'err');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const entries = registry?.entries || [];
  const allCenters = registry?.allCenters || [];
  const unmappedCenters = useMemo(() => allCenters.filter((c) => !c.currentApUrl), [allCenters]);
  const specialCount = useMemo(
    () => entries.filter((e) => !e.enabled || e.hasCustomAuth || Boolean(e.apiBaseUrl)).length,
    [entries]
  );

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return entries.filter((e) => {
      if (filterTab === 'shared' && !e.shared) return false;
      if (filterTab === 'special' && e.enabled && !e.hasCustomAuth && !e.apiBaseUrl) return false;
      if (!q) return true;
      return (
        e.webUrl.toLowerCase().includes(q) ||
        e.displayUrl.toLowerCase().includes(q) ||
        e.resolvedApiBaseUrl.toLowerCase().includes(q) ||
        e.label.toLowerCase().includes(q) ||
        e.username.toLowerCase().includes(q) ||
        e.notes.toLowerCase().includes(q) ||
        e.centers.some((c) => c.toLowerCase().includes(q))
      );
    });
  }, [entries, filterTab, searchQuery]);

  const filteredUnmapped = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return unmappedCenters;
    return unmappedCenters.filter(
      (c) => c.name.toLowerCase().includes(q) || c.location.toLowerCase().includes(q)
    );
  }, [unmappedCenters, searchQuery]);

  const openCreateModal = (preselectedCenters: string[] = []) => {
    setEditForm({
      isNew: true,
      originalWebUrl: '',
      webUrl: '',
      apiBaseUrl: '',
      label: '',
      enabled: true,
      useCustomAuth: false,
      username: '',
      password: '',
      clearPassword: false,
      hasPassword: false,
      notes: '',
      centers: preselectedCenters,
      syncDialPlan: true,
    });
    setCenterSearch('');
    setShowAdvancedFields(false);
    setModalTestRes(null);
  };

  const openEditModal = (entry: ApRegistryEntryDto) => {
    const hasCustom = Boolean(entry.username || entry.hasPassword);
    setEditForm({
      isNew: false,
      originalWebUrl: entry.webUrl,
      webUrl: entry.displayUrl || entry.webUrl,
      apiBaseUrl: entry.apiBaseUrl || '',
      label: entry.label || '',
      enabled: entry.enabled,
      useCustomAuth: hasCustom,
      username: entry.username || '',
      password: '',
      clearPassword: false,
      hasPassword: entry.hasPassword,
      notes: entry.notes || '',
      centers: [...entry.centers],
      syncDialPlan: true,
    });
    setCenterSearch('');
    setShowAdvancedFields(Boolean(entry.label || entry.apiBaseUrl));
    setModalTestRes(null);
  };

  const toggleCenterInForm = (name: string) => {
    setEditForm((prev) => {
      if (!prev) return prev;
      const exists = prev.centers.some((c) => c.toLowerCase() === name.toLowerCase());
      return {
        ...prev,
        centers: exists
          ? prev.centers.filter((c) => c.toLowerCase() !== name.toLowerCase())
          : [...prev.centers, name],
      };
    });
  };

  const handleSaveEntry = async () => {
    if (!editForm) return;
    if (!editForm.webUrl.trim()) {
      notify('AP Web URL을 입력하세요.', 'warn');
      return;
    }
    setSavingEntry(true);
    try {
      const updated = await api.saveApRegistry({
        originalWebUrl: editForm.originalWebUrl || undefined,
        webUrl: editForm.webUrl.trim(),
        apiBaseUrl: editForm.apiBaseUrl.trim(),
        label: editForm.label.trim(),
        enabled: editForm.enabled,
        username: editForm.useCustomAuth ? editForm.username.trim() : '',
        password: editForm.useCustomAuth && editForm.password ? editForm.password : undefined,
        clearPassword: !editForm.useCustomAuth ? true : editForm.clearPassword,
        notes: editForm.notes.trim(),
        centers: editForm.centers,
        syncDialPlan: editForm.syncDialPlan,
      });
      setRegistry(updated);
      setEditForm(null);
      notify(editForm.isNew ? '새 AP가 등록되었습니다.' : 'AP 설정이 저장되었습니다.', 'ok');
    } catch (e: any) {
      notify(e.message || 'AP 저장 실패', 'err');
    } finally {
      setSavingEntry(false);
    }
  };

  const handleDeleteEntry = async () => {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    try {
      const updated = await api.deleteApRegistry(deleteTarget.webUrl, deleteClearDialPlan);
      setRegistry(updated);
      setDeleteTarget(null);
      notify('AP 등록이 삭제되었습니다.', 'ok');
    } catch (e: any) {
      notify(e.message || 'AP 삭제 실패', 'err');
    } finally {
      setDeleteBusy(false);
    }
  };

  const handleQuickAttach = async (targetEntry: ApRegistryEntryDto) => {
    if (!attachCenter) return;
    setAttachBusy(true);
    try {
      const nextCenters = targetEntry.centers.some(
        (c) => c.toLowerCase() === attachCenter.name.toLowerCase()
      )
        ? targetEntry.centers
        : [...targetEntry.centers, attachCenter.name];
      const updated = await api.saveApRegistry({
        originalWebUrl: targetEntry.webUrl,
        webUrl: targetEntry.displayUrl || targetEntry.webUrl,
        apiBaseUrl: targetEntry.apiBaseUrl,
        label: targetEntry.label,
        enabled: targetEntry.enabled,
        username: targetEntry.username,
        notes: targetEntry.notes,
        centers: nextCenters,
        syncDialPlan: true,
      });
      setRegistry(updated);
      setAttachCenter(null);
      notify(`'${attachCenter.name}' → ${targetEntry.webUrl} 연결 완료`, 'ok');
    } catch (e: any) {
      notify(e.message || 'AP 연결 실패', 'err');
    } finally {
      setAttachBusy(false);
    }
  };

  const handleRowTest = async (entry: ApRegistryEntryDto) => {
    setRowTestingUrl(entry.webUrl);
    try {
      const res = await api.testApConnection({
        customerName: entry.centers[0] || undefined,
        webUrl: entry.webUrl,
        apiBaseUrl: entry.apiBaseUrl || undefined,
      });
      setRowTestResults((prev) => ({
        ...prev,
        [entry.webUrl]: {
          ok: res.ok,
          text: res.ok
            ? `[${res.elapsedSeconds}s] ${res.summary}`
            : res.error || '연결 실패',
        },
      }));
      notify(res.ok ? `연결 성공 (${entry.webUrl})` : `연결 실패: ${res.error}`, res.ok ? 'ok' : 'err');
    } catch (e: any) {
      setRowTestResults((prev) => ({
        ...prev,
        [entry.webUrl]: { ok: false, text: e.message || '연결 오류' },
      }));
      notify(e.message || '연결 테스트 오류', 'err');
    } finally {
      setRowTestingUrl('');
    }
  };

  const handleModalTest = async () => {
    if (!editForm || !editForm.webUrl.trim()) return;
    setModalTestBusy(true);
    setModalTestRes(null);
    try {
      const res = await api.testApConnection({
        customerName: editForm.centers[0] || undefined,
        webUrl: editForm.webUrl.trim(),
        apiBaseUrl: editForm.apiBaseUrl.trim() || undefined,
        username: editForm.useCustomAuth && editForm.username.trim() ? editForm.username.trim() : undefined,
        password: editForm.useCustomAuth && editForm.password ? editForm.password : undefined,
      });
      setModalTestRes(res);
      notify(res.ok ? 'AP 연결 테스트 성공' : `AP 연결 실패: ${res.error}`, res.ok ? 'ok' : 'err');
    } catch (e: any) {
      notify(e.message || 'AP 연결 테스트 실패', 'err');
    } finally {
      setModalTestBusy(false);
    }
  };

  const handleSaveGlobalAuth = async () => {
    setGlobalSaving(true);
    try {
      const payload: Record<string, unknown> = {
        enabled: apEnabled,
        defaultUsername: apDefaultUsername.trim() || 'UP001',
        autoRotatePassword: apAutoRotate,
        trustSelfSigned: apTrustSsl,
        defaultDnFallback: apDnFallback.trim() || '00000',
        overrides: apLegacyOverrides.map((ov) => ({
          customerName: ov.customerName.trim(),
          enabled: ov.enabled !== false,
          overrideApUrl: ov.overrideApUrl.trim(),
          username: ov.username.trim(),
          notes: ov.notes.trim(),
        })),
      };
      if (apDefaultPassword) payload.defaultPassword = apDefaultPassword;
      if (apSecondaryPassword) payload.secondaryPassword = apSecondaryPassword;
      const saved = await api.updateSettings({ ap: payload as any });
      setApDefaultPassword('');
      setApSecondaryPassword('');
      if (saved.ap) {
        setHasApDefaultPw(Boolean(saved.ap.hasDefaultPassword));
        setHasApSecondaryPw(Boolean(saved.ap.hasSecondaryPassword));
        setApRotatedCount(saved.ap.rotatedCount || 0);
      }
      setGlobalModalOpen(false);
      await loadAll();
      notify('AP 공통 인증 설정이 저장되었습니다.', 'ok');
    } catch (e: any) {
      notify(e.message || '공통 설정 저장 실패', 'err');
    } finally {
      setGlobalSaving(false);
    }
  };

  const modalCenterOptions = useMemo(() => {
    const q = centerSearch.trim().toLowerCase();
    return allCenters.filter((c) => {
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.location.toLowerCase().includes(q) ||
        c.currentApUrl.toLowerCase().includes(q)
      );
    });
  }, [allCenters, centerSearch]);

  const attachEntryOptions = useMemo(() => {
    const q = attachSearch.trim().toLowerCase();
    return entries.filter((e) => {
      if (!q) return true;
      return (
        e.webUrl.toLowerCase().includes(q) ||
        e.label.toLowerCase().includes(q) ||
        e.centers.some((c) => c.toLowerCase().includes(q))
      );
    });
  }, [entries, attachSearch]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      {/* Standard 62px Sub-Header */}
      <div className="sub-header person-sub-header">
        <div className="block-title-group" style={{ minWidth: 0 }}>
          {onBack && (
            <button type="button" className="prov-center-back-btn" onClick={onBack}>
              <ArrowLeft size={13} /> 포탈 관리
            </button>
          )}
          <span className="block-title">업무 AP 관리</span>
          <span className={`pill ${apEnabled && hasApDefaultPw ? 'ok' : 'warn'}`} style={{ fontSize: 11 }}>
            <span className="dot" />
            {apEnabled ? `공통 ${apDefaultUsername}` : '전체 비활성'}
          </span>
          {registry && (
            <span className="pill neutral mono" style={{ fontSize: 11 }}>
              AP {registry.totalApCount} · 공유 {registry.sharedApCount} · 센터 {registry.mappedCenterCount}
            </span>
          )}
        </div>

        <div className="person-sub-header-center">
          <SegmentedTabs<ApFilterTab>
            variant="mode"
            value={filterTab}
            onChange={setFilterTab}
            ariaLabel="AP 필터"
            items={[
              { value: 'all', label: `전체 (${entries.length})` },
              { value: 'shared', label: `공유 AP (${registry?.sharedApCount || 0})` },
              { value: 'special', label: `제외·예외 (${specialCount})` },
              { value: 'unmapped', label: `미연결 센터 (${unmappedCenters.length})` },
            ]}
          />
        </div>

        <div className="person-sub-header-right" style={{ display: 'flex', gap: 6 }}>
          <button type="button" className="btn sm" onClick={() => setGlobalModalOpen(true)}>
            <Settings size={13} /> 공통 인증
          </button>
          <button type="button" className="btn sm primary" onClick={() => openCreateModal()}>
            <Plus size={13} /> AP 등록
          </button>
        </div>
      </div>

      {/* Main Content */}
      <div className="portal-page-viewport is-scroll">
        <div className="portal-page-shell" style={{ maxWidth: 1260, gap: 12 }}>
          {/* Search & Refresh Toolbar */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
            <div style={{ position: 'relative', flex: '1 1 300px', maxWidth: 460 }}>
              <Search
                size={14}
                style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--muted)' }}
              />
              <input
                className="input sm"
                style={{ paddingLeft: 32 }}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  filterTab === 'unmapped'
                    ? '미연결 센터명 · 위치 검색...'
                    : 'AP URL · API Base · 센터명 · 별칭 · 비고 검색...'
                }
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  style={{
                    position: 'absolute',
                    right: 8,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    border: 'none',
                    background: 'transparent',
                    color: 'var(--muted)',
                    cursor: 'pointer',
                    padding: 2,
                    display: 'inline-flex',
                  }}
                >
                  <X size={13} />
                </button>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {apRotatedCount > 0 && (
                <span className="pill neutral mono" style={{ fontSize: 11 }}>
                  회전 캐시 {apRotatedCount}개 AP
                </span>
              )}
              <button type="button" className="btn sm" disabled={loading} onClick={() => void loadAll()}>
                <RefreshCw size={13} className={loading ? 'spin' : ''} /> 새로고침
              </button>
            </div>
          </div>

          {/* Table View */}
          {loading && !registry ? (
            <div className="card" style={{ padding: 36, textAlign: 'center', color: 'var(--muted)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
              <Loader2 size={16} className="spin" /> AP 목록 조회 중...
            </div>
          ) : filterTab === 'unmapped' ? (
            <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th style={{ width: 44, textAlign: 'center' }}>#</th>
                      <th>센터명</th>
                      <th style={{ width: 120 }}>위치</th>
                      <th style={{ width: 110 }}>출처</th>
                      <th style={{ width: 250, textAlign: 'right' }}>연결</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredUnmapped.length === 0 ? (
                      <tr>
                        <td colSpan={5} style={{ textAlign: 'center', padding: 28, color: 'var(--muted)' }}>
                          미연결 센터가 없습니다.
                        </td>
                      </tr>
                    ) : (
                      filteredUnmapped.map((c, idx) => (
                        <tr key={c.name}>
                          <td style={{ textAlign: 'center', color: 'var(--muted)' }} className="mono">{idx + 1}</td>
                          <td style={{ fontWeight: 600 }}>{c.name}</td>
                          <td style={{ color: 'var(--muted)' }}>{c.location || '-'}</td>
                          <td>
                            <span className={`pill ${c.inDialPlan ? 'neutral' : 'warn'}`} style={{ fontSize: 10.5 }}>
                              {c.inDialPlan ? '선번장' : 'Config 전용'}
                            </span>
                          </td>
                          <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                            <div style={{ display: 'inline-flex', gap: 6 }}>
                              <button
                                type="button"
                                className="btn xs"
                                onClick={() => {
                                  setAttachCenter(c);
                                  setAttachSearch('');
                                }}
                              >
                                <Link2 size={11} /> 기존 AP에 연결
                              </button>
                              <button
                                type="button"
                                className="btn xs primary"
                                onClick={() => openCreateModal([c.name])}
                              >
                                <Plus size={11} /> 새 AP 등록
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th style={{ minWidth: 260 }}>AP URL</th>
                      <th style={{ minWidth: 260 }}>연결 센터</th>
                      <th style={{ width: 145 }}>인증 계정</th>
                      <th style={{ width: 185 }}>상태</th>
                      <th style={{ width: 185, textAlign: 'right' }}>작업</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredEntries.length === 0 ? (
                      <tr>
                        <td colSpan={5} style={{ textAlign: 'center', padding: 28, color: 'var(--muted)' }}>
                          조건에 맞는 AP가 없습니다.
                        </td>
                      </tr>
                    ) : (
                      filteredEntries.map((entry) => {
                        const rowRes = rowTestResults[entry.webUrl];
                        const isTesting = rowTestingUrl === entry.webUrl;
                        const apiDiffers =
                          entry.resolvedApiBaseUrl &&
                          entry.resolvedApiBaseUrl.toLowerCase() !== entry.webUrl.toLowerCase();
                        return (
                          <tr key={entry.webUrl}>
                            <td>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                <button
                                  type="button"
                                  className="mono"
                                  style={{
                                    border: 'none',
                                    background: 'transparent',
                                    padding: 0,
                                    color: 'var(--primary)',
                                    fontWeight: 600,
                                    fontSize: 12.5,
                                    cursor: 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 4,
                                    textAlign: 'left',
                                  }}
                                  onClick={() => openExternalUrl(entry.displayUrl || entry.webUrl)}
                                >
                                  <span>{entry.webUrl}</span>
                                  <ExternalLink size={11} />
                                </button>
                                <button
                                  type="button"
                                  className="btn xs"
                                  style={{ padding: '1px 5px' }}
                                  title="URL 복사"
                                  onClick={() => {
                                    navigator.clipboard.writeText(entry.displayUrl || entry.webUrl);
                                    notify(`URL 복사: ${entry.displayUrl || entry.webUrl}`, 'ok');
                                  }}
                                >
                                  <Copy size={10} />
                                </button>
                                {entry.label && (
                                  <span className="pill neutral" style={{ fontSize: 10.5 }}>
                                    {entry.label}
                                  </span>
                                )}
                              </div>
                              {apiDiffers && (
                                <div className="mono" style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>
                                  API: {entry.resolvedApiBaseUrl}
                                  {entry.apiBaseUrl ? ' (수동)' : ''}
                                </div>
                              )}
                              {rowRes && (
                                <div
                                  style={{
                                    fontSize: 11,
                                    marginTop: 4,
                                    color: rowRes.ok ? 'var(--ok-fg)' : 'var(--err-fg)',
                                  }}
                                >
                                  {rowRes.text}
                                </div>
                              )}
                            </td>

                            <td>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                                {entry.shared && (
                                  <span className="chip" style={{ fontSize: 10.5, fontWeight: 700 }}>
                                    공유 {entry.centers.length}센터
                                  </span>
                                )}
                                {entry.centers.length === 0 ? (
                                  <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>미연결</span>
                                ) : (
                                  entry.centers.map((cn) => (
                                    <span key={cn} className="pill neutral" style={{ fontSize: 11 }}>
                                      {cn}
                                    </span>
                                  ))
                                )}
                              </div>
                            </td>

                            <td className="mono" style={{ fontSize: 11.5 }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                                {entry.hasCustomAuth ? (
                                  <span className="pill warn" style={{ fontSize: 10.5 }}>
                                    개별 {entry.username || apDefaultUsername}
                                  </span>
                                ) : (
                                  <span style={{ color: 'var(--muted)' }}>공통 ({apDefaultUsername})</span>
                                )}
                                {entry.hasPassword && (
                                  <span className="pill ok" style={{ fontSize: 10 }}>PW</span>
                                )}
                                {entry.hasRotatedPassword && (
                                  <span className="pill neutral" style={{ fontSize: 10 }}>회전</span>
                                )}
                              </div>
                            </td>

                            <td>
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                                <span className={`pill ${entry.enabled ? 'ok' : 'warn'}`} style={{ width: 'fit-content', fontSize: 10.5 }}>
                                  <span className="dot" />
                                  {entry.enabled ? '연동 활성' : '연동 제외'}
                                </span>
                                {entry.notes && (
                                  <span style={{ fontSize: 11, color: 'var(--muted)' }}>{entry.notes}</span>
                                )}
                              </div>
                            </td>

                            <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                              <div style={{ display: 'inline-flex', gap: 5 }}>
                                <button
                                  type="button"
                                  className="btn xs"
                                  disabled={isTesting}
                                  onClick={() => void handleRowTest(entry)}
                                >
                                  {isTesting ? <Loader2 size={11} className="spin" /> : <PlugZap size={11} />}
                                  테스트
                                </button>
                                <button
                                  type="button"
                                  className="btn xs"
                                  onClick={() => openEditModal(entry)}
                                >
                                  <Edit3 size={11} /> 편집
                                </button>
                                <button
                                  type="button"
                                  className="btn xs danger"
                                  onClick={() => {
                                    setDeleteTarget(entry);
                                    setDeleteClearDialPlan(true);
                                  }}
                                >
                                  <Trash2 size={11} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Modal 1: Register / Edit AP (Draggable via .modal-header) */}
      {editForm && (
        <div className="modal-backdrop" onClick={() => !savingEntry && setEditForm(null)}>
          <div
            className="modal-card"
            style={{ width: 680, maxWidth: 'calc(100vw - 32px)', maxHeight: '90vh', display: 'flex', flexDirection: 'column' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Globe size={16} style={{ color: 'var(--primary)' }} />
                <span style={{ fontWeight: 700, fontSize: 14 }}>
                  {editForm.isNew ? '새 업무 AP 등록' : '업무 AP 설정 편집'}
                </span>
                {editForm.centers.length >= 2 && (
                  <span className="chip" style={{ fontSize: 11 }}>공유 {editForm.centers.length}센터</span>
                )}
              </div>
              <button type="button" className="btn xs" disabled={savingEntry} onClick={() => setEditForm(null)}>
                <X size={12} /> 닫기
              </button>
            </div>

            <div className="modal-body" style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
              {/* Primary URL */}
              <div>
                <label className="field-label">AP Web URL (필수)</label>
                <input
                  className="input mono"
                  value={editForm.webUrl}
                  onChange={(e) => {
                    setEditForm({ ...editForm, webUrl: e.target.value });
                    setModalTestRes(null);
                  }}
                  placeholder="https://new-ap.lbucess.com 또는 http://10.62.130.220:12311/login"
                />
              </div>

              {/* Multi-Center Assignment */}
              <div style={{ border: '1px solid var(--border)', borderRadius: 10, padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 12, fontWeight: 700 }}>
                    연결 센터 ({editForm.centers.length}개 선택)
                  </span>
                  <input
                    className="input sm"
                    style={{ width: 220 }}
                    value={centerSearch}
                    onChange={(e) => setCenterSearch(e.target.value)}
                    placeholder="센터명 · 위치 검색..."
                  />
                </div>

                {editForm.centers.length > 0 && (
                  <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                    {editForm.centers.map((cn) => (
                      <span
                        key={cn}
                        className="chip"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11.5 }}
                      >
                        {cn}
                        <button
                          type="button"
                          onClick={() => toggleCenterInForm(cn)}
                          style={{
                            border: 'none',
                            background: 'transparent',
                            color: 'inherit',
                            cursor: 'pointer',
                            padding: 0,
                            display: 'inline-flex',
                          }}
                        >
                          <X size={11} />
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                <div
                  style={{
                    maxHeight: 190,
                    overflowY: 'auto',
                    border: '1px solid var(--border)',
                    borderRadius: 8,
                    padding: 6,
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))',
                    gap: 4,
                    background: 'var(--surface-alt)',
                  }}
                >
                  {modalCenterOptions.map((c) => {
                    const checked = editForm.centers.some((x) => x.toLowerCase() === c.name.toLowerCase());
                    const otherAp =
                      c.currentApUrl &&
                      c.currentApUrl.toLowerCase() !== (editForm.originalWebUrl || '').toLowerCase() &&
                      c.currentApUrl.toLowerCase() !== editForm.webUrl.trim().replace(/\/login\/?$/i, '').replace(/\/+$/, '').toLowerCase();
                    return (
                      <label
                        key={c.name}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                          padding: '5px 7px',
                          borderRadius: 7,
                          fontSize: 12,
                          cursor: 'pointer',
                          background: checked ? 'var(--chip-bg)' : 'var(--surface)',
                          border: `1px solid ${checked ? 'var(--primary)' : 'var(--border)'}`,
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleCenterInForm(c.name)}
                        />
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontWeight: checked ? 700 : 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {c.name}
                          </div>
                          {otherAp && (
                            <div className="mono" style={{ fontSize: 10, color: 'var(--warn-fg)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              기존: {c.currentApUrl}
                            </div>
                          )}
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Status + Notes + DialPlan Sync */}
              <div className="infra-summary-grid-2" style={{ marginBottom: 0 }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, justifyContent: 'center' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12.5, fontWeight: 600, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={editForm.enabled}
                      onChange={(e) => setEditForm({ ...editForm, enabled: e.target.checked })}
                    />
                    <span>API 연동 활성 (해제 시 자동 생성·수집 제외)</span>
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={editForm.syncDialPlan}
                      onChange={(e) => setEditForm({ ...editForm, syncDialPlan: e.target.checked })}
                    />
                    <span>선번장 AP URL 자동 동기화</span>
                  </label>
                </div>
                <div>
                  <label className="field-label">비고 / 제외 사유</label>
                  <input
                    className="input sm"
                    value={editForm.notes}
                    onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
                    placeholder="예: 구글 OTP 활성 제외, UP004 전용"
                  />
                </div>
              </div>

              {/* Progressive Disclosure 1: Optional Custom Auth */}
              <div style={{ border: '1px solid var(--border)', borderRadius: 9, padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={editForm.useCustomAuth}
                    onChange={(e) => setEditForm({ ...editForm, useCustomAuth: e.target.checked })}
                  />
                  <KeyRound size={13} />
                  <span>개별 관리자 계정 사용 (미선택 시 공통 {apDefaultUsername} 적용)</span>
                </label>

                {editForm.useCustomAuth && (
                  <div className="infra-summary-grid-2 prov-input-ready-reveal" style={{ marginBottom: 0 }}>
                    <div>
                      <label className="field-label">개별 계정 ID</label>
                      <input
                        className="input sm mono"
                        value={editForm.username}
                        onChange={(e) => setEditForm({ ...editForm, username: e.target.value })}
                        placeholder="예: UP004"
                      />
                    </div>
                    <div>
                      <label className="field-label">
                        개별 비밀번호 {editForm.hasPassword && !editForm.clearPassword && <span className="pill ok" style={{ marginLeft: 4 }}>저장됨</span>}
                      </label>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <input
                          type="password"
                          className="input sm"
                          value={editForm.password}
                          onChange={(e) => setEditForm({ ...editForm, password: e.target.value, clearPassword: false })}
                          placeholder={editForm.hasPassword ? '유지 (변경 시 입력)' : '미입력 시 공통 비밀번호'}
                        />
                        {editForm.hasPassword && !editForm.clearPassword && (
                          <button
                            type="button"
                            className="btn xs danger"
                            onClick={() => setEditForm({ ...editForm, clearPassword: true, password: '' })}
                          >
                            초기화
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Progressive Disclosure 2: Advanced Alias / API Base URL */}
              <div style={{ border: '1px solid var(--border)', borderRadius: 9, padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <button
                  type="button"
                  onClick={() => setShowAdvancedFields((v) => !v)}
                  style={{
                    border: 'none',
                    background: 'transparent',
                    padding: 0,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 12,
                    fontWeight: 700,
                    color: 'var(--text)',
                    cursor: 'pointer',
                  }}
                >
                  {showAdvancedFields ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                  <span>고급 설정 (별칭 · API Base URL 수동 지정)</span>
                </button>
                {showAdvancedFields && (
                  <div className="infra-summary-grid-2 prov-input-ready-reveal" style={{ marginBottom: 0 }}>
                    <div>
                      <label className="field-label">별칭 (선택)</label>
                      <input
                        className="input sm"
                        value={editForm.label}
                        onChange={(e) => setEditForm({ ...editForm, label: e.target.value })}
                        placeholder="예: 세종텔레콤 공용 AP"
                      />
                    </div>
                    <div>
                      <label className="field-label">API Base URL 수동 지정 (미입력 시 자동 감지)</label>
                      <input
                        className="input sm mono"
                        value={editForm.apiBaseUrl}
                        onChange={(e) => setEditForm({ ...editForm, apiBaseUrl: e.target.value })}
                        placeholder="예: http://10.62.130.220:14311"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Inline Live Connection Test Result */}
              {modalTestRes && (
                <div
                  className={modalTestRes.ok ? 'card' : 'prov-error-banner'}
                  style={
                    modalTestRes.ok
                      ? {
                          padding: '9px 12px',
                          fontSize: 12,
                          borderColor: 'var(--ok-border)',
                          background: 'var(--ok-bg)',
                          color: 'var(--ok-fg)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 6,
                        }
                      : undefined
                  }
                >
                  <div style={{ fontWeight: 600 }}>
                    {modalTestRes.ok
                      ? `[${modalTestRes.elapsedSeconds}s] API=${modalTestRes.apiBase} · ${modalTestRes.summary}`
                      : modalTestRes.error || '연결 실패'}
                  </div>
                  {modalTestRes.ok && modalTestRes.capabilities && (
                    <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                      <span className="pill neutral" style={{ fontSize: 10.5 }}>
                        {modalTestRes.capabilities.clientIpArray ? 'IP 배열' : 'IP 문자열'}
                      </span>
                      <span className="pill neutral" style={{ fontSize: 10.5 }}>
                        {modalTestRes.capabilities.dnRequired ? '내선 필수' : '내선 선택'}
                      </span>
                      {modalTestRes.capabilities.clientIpRequired && (
                        <span className="pill warn" style={{ fontSize: 10.5 }}>IP 필수</span>
                      )}
                      {modalTestRes.capabilities.dnDuplicateCheckUi && (
                        <span className="pill warn" style={{ fontSize: 10.5 }}>내선 중복체크</span>
                      )}
                      {modalTestRes.twoFaEnabled && (
                        <span className="pill warn" style={{ fontSize: 10.5 }}>2FA(OTP)</span>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
              <button
                type="button"
                className="btn sm"
                disabled={modalTestBusy || savingEntry || !editForm.webUrl.trim()}
                onClick={() => void handleModalTest()}
              >
                {modalTestBusy ? <Loader2 size={12} className="spin" /> : <PlugZap size={12} />}
                연결 테스트
              </button>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="btn sm" disabled={savingEntry} onClick={() => setEditForm(null)}>
                  취소
                </button>
                <button
                  type="button"
                  className="btn sm primary"
                  disabled={savingEntry || !editForm.webUrl.trim()}
                  onClick={() => void handleSaveEntry()}
                >
                  {savingEntry ? <Loader2 size={12} className="spin" /> : <Save size={12} />}
                  {editForm.isNew ? 'AP 등록' : '저장'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal 2: Quick Attach Unmapped Center to Existing Shared AP */}
      {attachCenter && (
        <div className="modal-backdrop" onClick={() => !attachBusy && setAttachCenter(null)}>
          <div
            className="modal-card"
            style={{ width: 540, maxWidth: 'calc(100vw - 32px)', maxHeight: '80vh', display: 'flex', flexDirection: 'column' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <span style={{ fontWeight: 700, fontSize: 14 }}>
                기존 AP에 연결 · {attachCenter.name}
              </span>
              <button type="button" className="btn xs" disabled={attachBusy} onClick={() => setAttachCenter(null)}>
                <X size={12} /> 닫기
              </button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10, overflowY: 'auto' }}>
              <input
                className="input sm"
                value={attachSearch}
                onChange={(e) => setAttachSearch(e.target.value)}
                placeholder="연결할 AP URL 또는 기존 센터명 검색..."
              />
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 340, overflowY: 'auto' }}>
                {attachEntryOptions.map((e) => (
                  <button
                    key={e.webUrl}
                    type="button"
                    disabled={attachBusy}
                    onClick={() => void handleQuickAttach(e)}
                    style={{
                      textAlign: 'left',
                      padding: '8px 10px',
                      borderRadius: 9,
                      border: '1px solid var(--border)',
                      background: 'var(--surface-alt)',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div className="mono" style={{ fontWeight: 600, fontSize: 12, color: 'var(--text)' }}>
                        {e.webUrl}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>
                        {e.centers.length > 0 ? e.centers.join(', ') : '미연결 AP'}
                      </div>
                    </div>
                    <span className="pill ok" style={{ fontSize: 10.5, flexShrink: 0 }}>
                      <Check size={11} /> 연결
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal 3: Global AP Auth Settings */}
      {globalModalOpen && (
        <div className="modal-backdrop" onClick={() => !globalSaving && setGlobalModalOpen(false)}>
          <div
            className="modal-card"
            style={{ width: 620, maxWidth: 'calc(100vw - 32px)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Settings size={15} style={{ color: 'var(--primary)' }} />
                <span style={{ fontWeight: 700, fontSize: 14 }}>업무 AP 공통 인증 설정</span>
              </div>
              <button type="button" className="btn xs" disabled={globalSaving} onClick={() => setGlobalModalOpen(false)}>
                <X size={12} /> 닫기
              </button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 12.5, fontWeight: 600 }}>
                <input type="checkbox" checked={apEnabled} onChange={(e) => setApEnabled(e.target.checked)} />
                <span>업무 AP 자동 연동 전체 활성화</span>
              </label>

              <div className="infra-fields-3">
                <div>
                  <label className="field-label">기본 관리자 ID</label>
                  <input
                    className="input mono"
                    value={apDefaultUsername}
                    onChange={(e) => setApDefaultUsername(e.target.value)}
                    placeholder="UP001"
                  />
                </div>
                <div>
                  <label className="field-label">
                    기본 비밀번호 {hasApDefaultPw && <span className="pill ok" style={{ marginLeft: 4 }}>저장됨</span>}
                  </label>
                  <input
                    type="password"
                    className="input"
                    value={apDefaultPassword}
                    onChange={(e) => setApDefaultPassword(e.target.value)}
                    placeholder={hasApDefaultPw ? '유지 (변경 시 입력)' : '비밀번호 입력'}
                  />
                </div>
                <div>
                  <label className="field-label">
                    순환 보조 비밀번호 {hasApSecondaryPw && <span className="pill ok" style={{ marginLeft: 4 }}>저장됨</span>}
                  </label>
                  <input
                    type="password"
                    className="input"
                    value={apSecondaryPassword}
                    onChange={(e) => setApSecondaryPassword(e.target.value)}
                    placeholder={hasApSecondaryPw ? '저장됨' : '미입력 시 !↔!! 자동 스왑'}
                  />
                </div>
              </div>

              <div className="infra-summary-grid-2" style={{ marginBottom: 0 }}>
                <div>
                  <label className="field-label">내선 미입력 시 Fallback DN</label>
                  <input
                    className="input mono"
                    value={apDnFallback}
                    onChange={(e) => setApDnFallback(e.target.value)}
                    placeholder="00000"
                  />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', gap: 6, fontSize: 12 }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                    <input type="checkbox" checked={apAutoRotate} onChange={(e) => setApAutoRotate(e.target.checked)} />
                    <span>비밀번호 만료 시 자동 회전</span>
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                    <input type="checkbox" checked={apTrustSsl} onChange={(e) => setApTrustSsl(e.target.checked)} />
                    <span>자체서명 HTTPS 인증서 허용</span>
                  </label>
                </div>
              </div>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn sm" disabled={globalSaving} onClick={() => setGlobalModalOpen(false)}>
                취소
              </button>
              <button type="button" className="btn sm primary" disabled={globalSaving} onClick={() => void handleSaveGlobalAuth()}>
                {globalSaving ? <Loader2 size={12} className="spin" /> : <Save size={12} />}
                공통 설정 저장
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal 4: Delete AP Confirm */}
      {deleteTarget && (
        <div className="modal-backdrop" onClick={() => !deleteBusy && setDeleteTarget(null)}>
          <div className="modal-card" style={{ width: 460, maxWidth: 'calc(100vw - 32px)' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <span style={{ fontWeight: 700, fontSize: 14 }}>AP 등록 삭제</span>
              <button type="button" className="btn xs" disabled={deleteBusy} onClick={() => setDeleteTarget(null)}>
                <X size={12} /> 닫기
              </button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="mono" style={{ fontWeight: 700, fontSize: 13 }}>{deleteTarget.webUrl}</div>
              {deleteTarget.centers.length > 0 && (
                <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                  연결 센터: {deleteTarget.centers.join(', ')}
                </div>
              )}
              <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={deleteClearDialPlan}
                  onChange={(e) => setDeleteClearDialPlan(e.target.checked)}
                />
                <span>선번장에 등록된 AP URL도 함께 해제</span>
              </label>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn sm" disabled={deleteBusy} onClick={() => setDeleteTarget(null)}>
                취소
              </button>
              <button type="button" className="btn sm danger" disabled={deleteBusy} onClick={() => void handleDeleteEntry()}>
                {deleteBusy ? <Loader2 size={12} className="spin" /> : <Trash2 size={12} />}
                삭제
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
