import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Download,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { useToast } from '../components/Toast';
import { SegmentedTabs } from '../components/SegmentedTabs';
import { UnusedIdleBadge } from '../components/UnusedIdleBadge';
import { UnusedResourcesTab } from '../components/UnusedResourcesTab';
import {
  CenterAuditResponse,
  CustomerDto,
  LookupItemDto,
  LookupSearchResponse,
  UnusedPreviewResponse,
  UnusedResourceItemDto,
} from '../types/portal';
import { LookupSearchBridge } from './DashboardPage';
import { UserPreferences } from '../utils/userPrefs';

interface Props {
  customers: CustomerDto[];
  externalSearch?: LookupSearchBridge | null;
  prefs?: UserPreferences;
  canLookup?: boolean;
  canUnusedRead?: boolean;
  canUnifiedDelete?: boolean;
  canProvisionWrite?: boolean;
  canPersonManage?: boolean;
  canApRead?: boolean;
  canMediaWrite?: boolean;
}

const isTestCustomerOrPath = (customer?: string, path?: string) => {
  const s = `${customer || ''} ${path || ''}`.toUpperCase();
  return s.includes('__TEST__') || s.includes('FTEST');
};

export const LookupPage: React.FC<Props> = ({
  customers,
  externalSearch,
  prefs,
  canLookup = true,
  canUnusedRead = false,
  canUnifiedDelete = false,
  canProvisionWrite = false,
  canPersonManage = false,
  canApRead = false,
  canMediaWrite = false,
}) => {
  const { notify } = useToast();
  const [mode, setMode] = useState<'search' | 'audit' | 'unused'>(() => (canLookup ? 'search' : 'unused'));
  const [unusedPreview, setUnusedPreview] = useState<UnusedPreviewResponse | null>(null);
  const [unusedSyncing, setUnusedSyncing] = useState(false);
  const [unusedInitialQuery, setUnusedInitialQuery] = useState('');
  const [selectedActivity, setSelectedActivity] = useState<UnusedResourceItemDto | null>(null);

  // Search controls (simplified capsule + Progressive Disclosure filter drawer)
  const [sourceMode, setSourceMode] = useState<'ALL' | 'CONFIG' | 'DIALPLAN'>('ALL');
  const [customerName, setCustomerName] = useState('전체');
  const [category, setCategory] = useState('ALL');
  const [query, setQuery] = useState('');
  const [exactMatch, setExactMatch] = useState(false);
  const [refresh, setRefresh] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);

  const [searchResp, setSearchResp] = useState<LookupSearchResponse | null>(null);
  const [selectedItem, setSelectedItem] = useState<LookupItemDto | null>(null);

  // Audit controls
  const [auditCustomer, setAuditCustomer] = useState('전체');
  const [auditResp, setAuditResp] = useState<CenterAuditResponse | null>(null);
  const [auditTab, setAuditTab] = useState<'summary' | 'pairs' | 'issues'>('issues');
  const [auditFilter, setAuditFilter] = useState('');
  const [onlyFavorites, setOnlyFavorites] = useState<boolean>(() => Boolean(prefs?.auditOnlyFavorites));
  const [skipTestFolders, setSkipTestFolders] = useState<boolean>(() => prefs?.auditSkipTestFolders ?? true);

  useEffect(() => {
    if (!prefs) return;
    setOnlyFavorites(Boolean(prefs.auditOnlyFavorites));
    setSkipTestFolders(prefs.auditSkipTestFolders);
  }, [prefs?.auditOnlyFavorites, prefs?.auditSkipTestFolders]);

  const [busy, setBusy] = useState(false);

  const runSearch = async (
    overrideQuery?: string,
    overrideCust?: string,
    overrideSrc?: 'ALL' | 'CONFIG' | 'DIALPLAN'
  ) => {
    const q = overrideQuery !== undefined ? overrideQuery : query;
    const cust = overrideCust !== undefined ? overrideCust : customerName;
    const src = overrideSrc !== undefined ? overrideSrc : sourceMode;
    if (overrideQuery !== undefined) setQuery(overrideQuery);
    if (overrideCust !== undefined) setCustomerName(overrideCust);
    if (overrideSrc !== undefined) setSourceMode(overrideSrc);
    setBusy(true);
    try {
      const resp = await api.lookupSearch({
        query: q,
        customerName: cust === '전체' ? '' : cust,
        sourceMode: src,
        category,
        exactMatch,
        refresh,
        limit: 1500,
      });
      setSearchResp(resp);
      setSelectedItem(null);
      setRefresh(false);
      notify(`조회 완료: ${resp.totalMatched}건`, 'ok');
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setBusy(false);
    }
  };

  const loadUnusedPreview = () => {
    if (!canUnusedRead) return;
    api
      .getUnusedPreview(5)
      .then((res) => {
        setUnusedPreview(res);
        setUnusedSyncing(Boolean(res.syncRunning));
      })
      .catch(() => {});
  };

  useEffect(() => {
    if (canUnusedRead) {
      loadUnusedPreview();
    } else {
      setUnusedPreview(null);
    }
  }, [canUnusedRead]);

  useEffect(() => {
    if (!unusedSyncing) return;
    const id = window.setInterval(() => {
      api
        .getUnusedStatus()
        .then((st) => {
          if (!st.running) {
            setUnusedSyncing(false);
            loadUnusedPreview();
          }
        })
        .catch(() => {});
    }, 2200);
    return () => window.clearInterval(id);
  }, [unusedSyncing]);

  useEffect(() => {
    if (!selectedItem || !canUnusedRead) {
      setSelectedActivity(null);
      return;
    }
    const key = (selectedItem.key || '').trim();
    if (!key) {
      setSelectedActivity(null);
      return;
    }
    const isExtCat = selectedItem.category === 'DN' || selectedItem.category === 'Place';
    const payload = isExtCat
      ? { customerName: selectedItem.customerInferred || '', extNums: [key] }
      : { customerName: selectedItem.customerInferred || '', agentKeys: [key, selectedItem.name].filter(Boolean) };
    api
      .lookupUnusedMap(payload)
      .then((res) => {
        const hit = isExtCat
          ? res.byExt[key]
          : res.byAgent[key.toLowerCase()] || res.byAgent[(selectedItem.name || '').toLowerCase()];
        setSelectedActivity(hit || null);
      })
      .catch(() => setSelectedActivity(null));
  }, [selectedItem, canUnusedRead]);

  const handleRefreshUnusedPreview = () => {
    if (unusedSyncing) return;
    setUnusedSyncing(true);
    api
      .triggerUnusedSync({ mode: 'INCREMENTAL' })
      .then((st) => {
        notify('미사용 자원 활동 이력 새로고침을 시작했습니다.', 'info');
        if (!st.running) {
          setUnusedSyncing(false);
          loadUnusedPreview();
        }
      })
      .catch((e: any) => {
        setUnusedSyncing(false);
        notify(e.message, 'err');
      });
  };

  useEffect(() => {
    if (!externalSearch) return;
    if (externalSearch.targetMode === 'unused' && canUnusedRead) {
      setUnusedInitialQuery(externalSearch.query || '');
      setMode('unused');
      return;
    }
    if (canLookup) {
      setMode('search');
      runSearch(externalSearch.query, externalSearch.customerName, externalSearch.sourceMode);
    } else if (canUnusedRead) {
      setUnusedInitialQuery(externalSearch.query || '');
      setMode('unused');
    }
  }, [externalSearch, canUnusedRead, canLookup]);

  const runAudit = async () => {
    setBusy(true);
    try {
      const resp = await api.auditCenter(auditCustomer === '전체' ? '' : auditCustomer, true);
      setAuditResp(resp);
      notify(
        `정합성 감사 완료 (${resp.totalCustomersAudited}개 고객사, 이슈 ${resp.issues.length}건)`,
        resp.issues.length === 0 ? 'ok' : 'warn'
      );
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setBusy(false);
    }
  };

  const exportSearchCsv = () => {
    if (!searchResp || searchResp.items.length === 0) return;
    const headers = ['출처', '분류', '유형', '키/번호', '이름', '스위치', '고객사', '폴더경로', '연관정보', '이상징후'];
    const rows = [
      headers,
      ...searchResp.items.map((x) => [
        x.source,
        x.category,
        x.subType,
        x.key,
        x.name,
        x.switchName,
        x.customerInferred,
        x.folderPath,
        x.relationSummary,
        (x.anomalies || []).join('; '),
      ]),
    ];
    const csv = '\uFEFF' + rows.map((r) => r.map((c) => `"${String(c || '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'lookup_results.csv';
    a.click();
  };

  const favSet = useMemo(() => new Set(prefs?.favoriteCustomers || []), [prefs?.favoriteCustomers]);
  const checkDnPlace = prefs?.auditCheckDnPlace ?? true;
  const checkLoginAcd = prefs?.auditCheckLoginAcd ?? true;

  const filteredIssues = useMemo(() => {
    const q = auditFilter.trim().toLowerCase();
    return (auditResp?.issues || []).filter((i) => {
      if (skipTestFolders && isTestCustomerOrPath(i.customer, i.folderPath)) return false;
      if (onlyFavorites && favSet.size > 0 && !favSet.has(i.customer)) return false;
      if (!checkDnPlace && ['UNLINKED_DN_PLACE', 'MISSING_AGENT_DN', 'MISSING_PLACE'].includes(i.code)) return false;
      if (!checkLoginAcd && ['MISSING_AGENT_LOGIN', 'MISSING_ACD_POS'].includes(i.code)) return false;
      if (!q) return true;
      return (
        i.customer.toLowerCase().includes(q) ||
        i.target.toLowerCase().includes(q) ||
        i.detail.toLowerCase().includes(q) ||
        i.code.toLowerCase().includes(q)
      );
    });
  }, [auditResp, auditFilter, skipTestFolders, onlyFavorites, favSet, checkDnPlace, checkLoginAcd]);

  const filteredPairs = useMemo(() => {
    const q = auditFilter.trim().toLowerCase();
    return (auditResp?.pairRows || []).filter((p) => {
      if (skipTestFolders && isTestCustomerOrPath(p.customer, `${p.primaryPath} ${p.secondaryPath}`)) return false;
      if (onlyFavorites && favSet.size > 0 && !favSet.has(p.customer)) return false;
      if (!checkDnPlace && p.kind === 'DN↔Place') return false;
      if (!checkLoginAcd && p.kind === 'Login↔ACD') return false;
      if (!q) return true;
      return (
        p.customer.toLowerCase().includes(q) ||
        p.number.toLowerCase().includes(q) ||
        p.status.toLowerCase().includes(q) ||
        p.linkedInfo.toLowerCase().includes(q)
      );
    });
  }, [auditResp, auditFilter, skipTestFolders, onlyFavorites, favSet, checkDnPlace, checkLoginAcd]);

  const filteredSummaries = useMemo(() => {
    const q = auditFilter.trim().toLowerCase();
    return (auditResp?.centerSummaries || []).filter((s) => {
      if (skipTestFolders && isTestCustomerOrPath(s.customer)) return false;
      if (onlyFavorites && favSet.size > 0 && !favSet.has(s.customer)) return false;
      if (!q) return true;
      return s.customer.toLowerCase().includes(q) || (s.floor || '').toLowerCase().includes(q);
    });
  }, [auditResp, auditFilter, skipTestFolders, onlyFavorites, favSet]);

  const hasActiveFilter =
    sourceMode !== 'ALL' || customerName !== '전체' || category !== 'ALL' || exactMatch || refresh;

  const resetFilters = () => {
    setSourceMode('ALL');
    setCustomerName('전체');
    setCategory('ALL');
    setExactMatch(false);
    setRefresh(false);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      <div className="sub-header">
        <div className="block-title-group">
          <span className="block-title">통합 조회</span>
        </div>
        <SegmentedTabs
          value={mode}
          onChange={setMode}
          ariaLabel="통합 조회 모드 전환"
          items={[
            ...(canLookup
              ? [
                  {
                    value: 'search' as const,
                    label: (
                      <>
                        <Search size={12} /> 통합 교차 검색
                      </>
                    ),
                  },
                  {
                    value: 'audit' as const,
                    label: (
                      <>
                        <ShieldCheck size={12} /> 센터 정합성 감사
                      </>
                    ),
                  },
                ]
              : []),
            ...(canUnusedRead
              ? [
                  {
                    value: 'unused' as const,
                    label: (
                      <>
                        <Clock size={12} /> 미사용 자원
                      </>
                    ),
                  },
                ]
              : []),
          ]}
        />
      </div>

      {mode === 'unused' && canUnusedRead ? (
        <UnusedResourcesTab
          key="unused"
          canLookup={canLookup}
          initialSearch={unusedInitialQuery}
          canUnifiedDelete={canUnifiedDelete}
          canProvisionWrite={canProvisionWrite}
          canPersonManage={canPersonManage}
          canApRead={canApRead}
          canMediaWrite={canMediaWrite}
          onSearchResource={(q, cust) => {
            if (!canLookup) return;
            setMode('search');
            void runSearch(q, cust, 'ALL');
          }}
        />
      ) : mode === 'search' && canLookup ? (
        <div key="search" className={`lookup-workspace tab-panel-enter ${searchResp ? 'is-searched' : ''}`}>
          <div className="lookup-top-spacer" />

          <div className="lookup-search-dock">
            {!searchResp && (
              <div className="lookup-hero-title">통합 검색</div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                runSearch();
              }}
              style={{ display: 'flex', flexDirection: 'column', gap: 10, width: '100%' }}
            >
              <div className="dash-search-row">
                <div className="dash-search-pill">
                  <input
                    className="dash-search-input"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="번호, 이름, 센터명, Login-ID 입력... (공란 검색 시 전체 조회)"
                    autoFocus={!externalSearch}
                  />
                  {query && (
                    <button
                      type="button"
                      className="btn xs"
                      style={{ border: 'none', background: 'transparent', color: 'var(--muted)', padding: '0 6px' }}
                      onClick={() => setQuery('')}
                      title="검색어 지우기"
                    >
                      <X size={14} />
                    </button>
                  )}
                  <button
                    type="button"
                    className={`dash-inline-filter-btn${filterOpen || hasActiveFilter ? ' is-active' : ''}`}
                    onClick={() => setFilterOpen((v) => !v)}
                  >
                    <span>상세 필터</span>
                    {hasActiveFilter && <span className="dash-inline-dot" />}
                    {filterOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                  </button>
                  <button type="submit" className="dash-search-submit" disabled={busy} title="통합 검색">
                    {busy ? <Loader2 size={18} className="spin" /> : <Search size={18} strokeWidth={2.2} />}
                  </button>
                </div>
              </div>

              {filterOpen && (
                <div className="dash-filter-drawer tab-panel-enter">
                  <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--muted)' }}>검색 범위</span>
                  <SegmentedTabs
                    value={sourceMode}
                    onChange={setSourceMode}
                    ariaLabel="검색 범위"
                    items={[
                      { value: 'ALL', label: 'Config + 선번장' },
                      { value: 'CONFIG', label: 'Config만' },
                      { value: 'DIALPLAN', label: '선번장만' },
                    ]}
                  />

                  <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--muted)', marginLeft: 4 }}>고객사</span>
                  <select
                    className="select sm"
                    style={{ width: 165 }}
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                  >
                    <option value="전체">전체 고객사</option>
                    {customers.map((c) => (
                      <option key={c.name} value={c.name}>{c.name}</option>
                    ))}
                  </select>

                  <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--muted)', marginLeft: 4 }}>분류</span>
                  <select
                    className="select sm"
                    style={{ width: 140 }}
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                  >
                    <option value="ALL">전체 분류</option>
                    <option value="DN">DN (내선/ACD/RSI)</option>
                    <option value="Place">Place</option>
                    <option value="AgentLogin">Agent Login</option>
                    <option value="Person">Person</option>
                    <option value="Group">Group (PG/AG/DNG)</option>
                    <option value="Script">Script</option>
                    <option value="DialPlan">선번장 데이터</option>
                  </select>

                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, cursor: 'pointer' }}>
                    <input type="checkbox" checked={exactMatch} onChange={(e) => setExactMatch(e.target.checked)} />
                    완전일치
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, cursor: 'pointer' }}>
                    <input type="checkbox" checked={refresh} onChange={(e) => setRefresh(e.target.checked)} />
                    새로고침
                  </label>

                  {hasActiveFilter && (
                    <button
                      type="button"
                      className="btn xs"
                      style={{ marginLeft: 'auto' }}
                      onClick={resetFilters}
                    >
                      <RotateCcw size={11} /> 필터 초기화
                    </button>
                  )}
                </div>
              )}
            </form>

            {!searchResp && canUnusedRead && (
              <div
                className="card"
                style={{
                  width: '100%',
                  marginTop: 18,
                  padding: '12px 14px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 700 }}>
                    <Clock size={14} style={{ color: 'var(--primary)' }} />
                    장기 미사용 자원
                  </span>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <button
                      type="button"
                      className="btn xs"
                      disabled={unusedSyncing}
                      onClick={handleRefreshUnusedPreview}
                      title={unusedPreview?.lastSyncAt ? `마지막 동기화: ${unusedPreview.lastSyncAt}` : '미사용 자원 새로고침'}
                    >
                      <RefreshCw size={11} className={unusedSyncing ? 'spin' : undefined} />
                      {unusedSyncing ? '갱신 중' : '새로고침'}
                    </button>
                    <button
                      type="button"
                      className="btn xs primary"
                      onClick={() => setMode('unused')}
                    >
                      장기 미사용 자원 전체보기 <ChevronRight size={12} />
                    </button>
                  </div>
                </div>

                {(unusedPreview?.items || []).length === 0 ? (
                  <div style={{ fontSize: 12, color: 'var(--muted)', padding: '6px 2px' }}>
                    {unusedSyncing
                      ? '활동 이력을 수집하고 있습니다...'
                      : '표시할 장기 미사용 자원이 없습니다.'}
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {(unusedPreview?.items || []).slice(0, 5).map((it) => (
                      <button
                        key={it.id}
                        type="button"
                        className="dash-shortcut-pill"
                        onClick={() => void runSearch(it.resourceKey, it.customerName || '전체', 'ALL')}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, minWidth: 0, overflow: 'hidden' }}>
                          <span className="chip" style={{ fontSize: 10.5, padding: '1px 6px' }}>
                            {it.resourceType === 'EXT' ? '내선' : '상담사'}
                          </span>
                          <span className="mono" style={{ fontWeight: 700 }}>{it.resourceKey}</span>
                          {it.displayName && it.displayName !== it.resourceKey && (
                            <span style={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {it.displayName}
                            </span>
                          )}
                          {it.customerName && (
                            <span style={{ fontSize: 11.5, color: 'var(--muted)', whiteSpace: 'nowrap' }}>
                              · {it.customerName}
                            </span>
                          )}
                        </span>
                        <UnusedIdleBadge item={it} showStage compact />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {searchResp && (
            <div className="lookup-results-shell">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  <span className="chip">
                    스캔 {searchResp.totalLoaded.toLocaleString()}건 · 매칭 {searchResp.totalMatched.toLocaleString()}건
                  </span>
                  {Object.entries(searchResp.categoryCounts).map(([k, v]) => (
                    <span key={k} className="pill">{k}: {v}</span>
                  ))}
                </div>
                <button
                  type="button"
                  className="btn xs"
                  disabled={!searchResp.items.length}
                  onClick={exportSearchCsv}
                >
                  <Download size={12} /> CSV 내보내기
                </button>
              </div>

              <div
                className="fit-grid-host"
                style={{
                  gridTemplateColumns: selectedItem ? '1fr 370px' : '1fr',
                  gap: 10,
                }}
              >
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>출처</th>
                        <th>분류</th>
                        <th>키 / 번호</th>
                        <th>이름</th>
                        <th>고객사</th>
                        <th>폴더 / 위치</th>
                        <th>연관 정보</th>
                        <th>이상</th>
                      </tr>
                    </thead>
                    <tbody>
                      {searchResp.items.length === 0 ? (
                        <tr>
                          <td colSpan={8} style={{ textAlign: 'center', color: 'var(--muted)', padding: 36 }}>
                            검색 결과가 없습니다.
                          </td>
                        </tr>
                      ) : (
                        searchResp.items.map((item) => (
                          <tr
                            key={item.id}
                            className={selectedItem?.id === item.id ? 'selected-row' : ''}
                            onClick={() =>
                              setSelectedItem((cur) => (cur?.id === item.id ? null : item))
                            }
                            style={{ cursor: 'pointer' }}
                          >
                            <td>
                              <span className={`pill ${item.source === 'DialPlan' ? 'warn' : 'ok'}`}>
                                {item.source}
                              </span>
                            </td>
                            <td>{item.subType || item.category}</td>
                            <td className="mono" style={{ fontWeight: 700 }}>{item.key}</td>
                            <td>{item.name}</td>
                            <td>{item.customerInferred || '-'}</td>
                            <td className="mono" style={{ fontSize: 11 }}>{item.folderPath}</td>
                            <td style={{ fontSize: 11.5 }}>{item.relationSummary}</td>
                            <td>
                              {item.anomalies && item.anomalies.length > 0 ? (
                                <span className="pill err">{item.anomalies.join(', ')}</span>
                              ) : (
                                '-'
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                {selectedItem && (
                  <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10, overflow: 'auto' }}>
                    <div className="block-header" style={{ marginBottom: 0 }}>
                      <span className="block-title">상세 속성 · 연관 관계</span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                        <button type="button" className="btn xs" onClick={() => setSelectedItem(null)}>
                          <X size={11} /> 닫기
                        </button>
                      </div>
                    </div>

                    <div style={{ fontSize: 13, fontWeight: 700 }}>
                      [{selectedItem.subType}] {selectedItem.name}
                    </div>
                    <div className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>
                      {selectedItem.folderPath}
                    </div>

                    {canUnusedRead && selectedActivity && (
                      <div
                        style={{
                          padding: '8px 10px',
                          borderRadius: 8,
                          background: 'var(--surface-alt)',
                          border: '1px solid var(--border)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 5,
                          fontSize: 11.5,
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                          <span style={{ fontWeight: 700 }}>미사용 일수</span>
                          <UnusedIdleBadge item={selectedActivity} showStage compact />
                        </div>
                        <div className="mono" style={{ color: 'var(--muted)', fontSize: 11 }}>
                          최종 활동: {selectedActivity.lastActiveAt || `기록 없음 (${selectedActivity.capDays}일+)`}
                          {selectedActivity.lastRecAt ? ` · 녹취 ${selectedActivity.lastRecAt}` : ''}
                          {selectedActivity.lastApLoginAt ? ` · AP ${selectedActivity.lastApLoginAt}` : ''}
                        </div>
                      </div>
                    )}

                    {selectedItem.relations && selectedItem.relations.length > 0 && (
                      <div>
                        <div className="field-label">연관 객체</div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                          {selectedItem.relations.map((r, i) => (
                            <button
                              key={i}
                              className="btn xs"
                              onClick={() => runSearch(r.targetKey || r.targetName)}
                              title={r.targetPath}
                            >
                              {r.relType}: {r.targetName}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    <div>
                      <div className="field-label">상세 필드</div>
                      <div className="table-wrap">
                        <table className="data-table">
                          <tbody>
                            {Object.entries(selectedItem.attributes || {}).map(([k, v]) => (
                              <tr key={k}>
                                <th style={{ position: 'static', width: 115 }}>{k}</th>
                                <td className="mono" style={{ fontSize: 11.5, wordBreak: 'break-all' }}>{v || '-'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      ) : (
        /* CENTER AUDIT */
        <div key="audit" className="portal-page-viewport is-fixed tab-panel-enter">
          <div className="portal-page-shell is-fill" style={{ gap: 10 }}>
            <div className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontWeight: 700, fontSize: 12 }}>감사 대상</span>
              <select className="select sm" style={{ width: 200 }} value={auditCustomer} onChange={(e) => setAuditCustomer(e.target.value)}>
                <option value="전체">전체 고객사 ({customers.length}개)</option>
                {customers.map((c) => (
                  <option key={c.name} value={c.name}>{c.name}</option>
                ))}
              </select>
              <button className="btn sm primary" disabled={busy} onClick={runAudit}>
                <RefreshCw size={12} /> {busy ? '감사 진행 중...' : '정합성 감사 실행'}
              </button>
              <input
                className="input sm"
                style={{ width: 200 }}
                value={auditFilter}
                onChange={(e) => setAuditFilter(e.target.value)}
                placeholder="고객사/번호/오류 필터..."
              />
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11.5, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={skipTestFolders}
                  onChange={(e) => setSkipTestFolders(e.target.checked)}
                />
                테스트폴더 제외
              </label>
              <label
                style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11.5, cursor: 'pointer' }}
                title={favSet.size === 0 ? '개인 설정에서 관심 고객사를 선택하면 필터가 적용됩니다' : ''}
              >
                <input
                  type="checkbox"
                  checked={onlyFavorites}
                  disabled={favSet.size === 0}
                  onChange={(e) => setOnlyFavorites(e.target.checked)}
                />
                관심 고객사만 ({favSet.size})
              </label>
            </div>

            {auditResp && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                <span className="chip">고객사 {filteredSummaries.length}/{auditResp.totalCustomersAudited}</span>
                <span className="pill ok">정상페어 {auditResp.stats.okPairs || 0}</span>
                <span className="pill warn">경고 {auditResp.stats.warnPairs || 0}</span>
                <span className="pill err">표시 이슈 {filteredIssues.length}</span>
              </div>
            )}
          </div>

          <SegmentedTabs
            value={auditTab}
            onChange={setAuditTab}
            style={{ alignSelf: 'flex-start' }}
            ariaLabel="정합성 감사 결과 탭"
            items={[
              { value: 'issues', label: '이상 · 누락 내역' },
              { value: 'pairs', label: 'DN↔Place · Login↔ACD 페어' },
              { value: 'summary', label: '고객사별 현황' },
            ]}
          />

          <div key={auditTab} className="table-wrap is-fit tab-panel-enter">
            {auditTab === 'issues' ? (
              <table className="data-table">
                <thead>
                  <tr><th>심각도</th><th>고객사</th><th>코드</th><th>대상</th><th>내용</th><th>폴더 경로</th></tr>
                </thead>
                <tbody>
                  {filteredIssues.map((is, idx) => (
                    <tr key={idx}>
                      <td><span className={`pill ${is.severity === 'ERROR' ? 'err' : 'warn'}`}>{is.severity}</span></td>
                      <td style={{ fontWeight: 700 }}>{is.customer}</td>
                      <td className="mono">{is.code}</td>
                      <td className="mono">{is.target}</td>
                      <td>{is.detail}</td>
                      <td className="mono" style={{ fontSize: 11 }}>{is.folderPath}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : auditTab === 'pairs' ? (
              <table className="data-table">
                <thead>
                  <tr><th>구분</th><th>고객사</th><th>번호</th><th>Primary</th><th>Secondary</th><th>연결 정보</th><th>상태</th><th>비고</th></tr>
                </thead>
                <tbody>
                  {filteredPairs.map((r, idx) => (
                    <tr key={idx}>
                      <td>{r.kind}</td>
                      <td style={{ fontWeight: 700 }}>{r.customer}</td>
                      <td className="mono">{r.number}</td>
                      <td><span className={`pill ${r.primaryExists ? 'ok' : 'err'}`}>{r.primaryExists ? '존재' : '누락'}</span></td>
                      <td><span className={`pill ${r.secondaryExists ? 'ok' : 'err'}`}>{r.secondaryExists ? '존재' : '누락'}</span></td>
                      <td className="mono" style={{ fontSize: 11 }}>{r.linkedInfo || '-'}</td>
                      <td><span className={`pill ${r.status === 'OK' ? 'ok' : 'warn'}`}>{r.status}</span></td>
                      <td style={{ fontSize: 11.5 }}>{r.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <table className="data-table">
                <thead>
                  <tr><th>고객사</th><th>위치</th><th>Agent DN</th><th>Place</th><th>Agent Login</th><th>ACD Pos</th><th>Person</th><th>RSI</th><th>이슈</th></tr>
                </thead>
                <tbody>
                  {filteredSummaries.map((s) => (
                    <tr key={s.customer}>
                      <td style={{ fontWeight: 700 }}>{s.customer}</td>
                      <td>{s.floor || '-'}</td>
                      <td className="mono">{s.agentDnCount}</td>
                      <td className="mono">{s.placeCount}</td>
                      <td className="mono">{s.agentLoginCount}</td>
                      <td className="mono">{s.acdPosCount}</td>
                      <td className="mono">{s.personCount}</td>
                      <td className="mono">{s.rsiCount}</td>
                      <td><span className={`pill ${s.issueCount > 0 ? 'warn' : 'ok'}`}>{s.issueCount}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          </div>
        </div>
      )}
    </div>
  );
};
