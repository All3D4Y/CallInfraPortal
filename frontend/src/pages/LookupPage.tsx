import React, { useEffect, useMemo, useState } from 'react';
import { Download, RefreshCw, Search, ShieldCheck } from 'lucide-react';
import { api } from '../api/client';
import { useToast } from '../components/Toast';
import {
  CenterAuditResponse,
  CustomerDto,
  LookupItemDto,
  LookupSearchResponse,
} from '../types/portal';
import { LookupSearchBridge } from './DashboardPage';
import { UserPreferences } from '../utils/userPrefs';

interface Props {
  customers: CustomerDto[];
  externalSearch?: LookupSearchBridge | null;
  prefs?: UserPreferences;
}

const isTestCustomerOrPath = (customer?: string, path?: string) => {
  const s = `${customer || ''} ${path || ''}`.toUpperCase();
  return s.includes('__TEST__') || s.includes('FTEST');
};

export const LookupPage: React.FC<Props> = ({ customers, externalSearch, prefs }) => {
  const { notify } = useToast();
  const [mode, setMode] = useState<'search' | 'audit'>('search');

  // Search controls
  const [sourceMode, setSourceMode] = useState<'ALL' | 'CONFIG' | 'DIALPLAN'>('ALL');
  const [customerName, setCustomerName] = useState('전체');
  const [category, setCategory] = useState('ALL');
  const [query, setQuery] = useState('');
  const [exactMatch, setExactMatch] = useState(false);
  const [refresh, setRefresh] = useState(false);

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
      setSelectedItem(resp.items[0] || null);
      setRefresh(false);
      notify(`조회 완료: ${resp.totalMatched}건 (${resp.elapsedSeconds}초)`, 'ok');
    } catch (e: any) {
      notify(e.message, 'err');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!externalSearch) return;
    setMode('search');
    runSearch(externalSearch.query, externalSearch.customerName, externalSearch.sourceMode);
  }, [externalSearch]);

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
    const rows = [headers, ...searchResp.items.map((x) => [
      x.source, x.category, x.subType, x.key, x.name, x.switchName,
      x.customerInferred, x.folderPath, x.relationSummary, (x.anomalies || []).join('; ')
    ])];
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

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      <div className="sub-header">
        <div className="block-title-group">
          <span className="block-accent" />
          <span className="block-title">통합 조회 · 정합성 감사</span>
          <span className="block-subtitle">
            Genesys Config + 선번장 DB 교차 검색 및 DN↔Place / Login↔ACD 정합성 감사
          </span>
        </div>
        <div className="segmented">
          <button className={`segmented-btn ${mode === 'search' ? 'active' : ''}`} onClick={() => setMode('search')}>
            <Search size={12} style={{ marginRight: 4, verticalAlign: 'middle' }} /> 통합 교차 검색
          </button>
          <button className={`segmented-btn ${mode === 'audit' ? 'active' : ''}`} onClick={() => setMode('audit')}>
            <ShieldCheck size={12} style={{ marginRight: 4, verticalAlign: 'middle' }} /> 센터 정합성 감사
          </button>
        </div>
      </div>

      {mode === 'search' ? (
        <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 10, padding: 12 }}>
          <div className="card" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            <div className="segmented">
              {(['ALL', 'CONFIG', 'DIALPLAN'] as const).map((sm) => (
                <button
                  key={sm}
                  className={`segmented-btn ${sourceMode === sm ? 'active' : ''}`}
                  onClick={() => setSourceMode(sm)}
                >
                  {sm === 'ALL' ? 'Config + 선번장' : sm === 'CONFIG' ? 'Config만' : '선번장만'}
                </button>
              ))}
            </div>

            <select className="select sm" style={{ width: 170 }} value={customerName} onChange={(e) => setCustomerName(e.target.value)}>
              <option value="전체">전체 고객사</option>
              {customers.map((c) => (
                <option key={c.name} value={c.name}>{c.name}</option>
              ))}
            </select>

            <select className="select sm" style={{ width: 130 }} value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="ALL">전체 분류</option>
              <option value="DN">DN (내선/ACD/RSI)</option>
              <option value="Place">Place</option>
              <option value="AgentLogin">Agent Login</option>
              <option value="Person">Person</option>
              <option value="Group">Group (PG/AG/DNG)</option>
              <option value="Script">Script</option>
              <option value="DialPlan">선번장 데이터</option>
            </select>

            <input
              className="input sm"
              style={{ flex: 1, minWidth: 210 }}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') runSearch(); }}
              placeholder="내선, Login-ID, 상담사명, 대표번호, Entity, 공백으로 AND 검색 (Enter)"
            />

            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11.5 }}>
              <input type="checkbox" checked={exactMatch} onChange={(e) => setExactMatch(e.target.checked)} />
              완전일치
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11.5 }}>
              <input type="checkbox" checked={refresh} onChange={(e) => setRefresh(e.target.checked)} />
              새로고침
            </label>

            <button className="btn sm primary" disabled={busy} onClick={() => runSearch()}>
              <Search size={12} /> {busy ? '조회 중...' : '조회'}
            </button>
            <button className="btn sm" disabled={!searchResp?.items.length} onClick={exportSearchCsv}>
              <Download size={12} /> CSV
            </button>
          </div>

          {searchResp && (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              <span className="chip">
                스캔 {searchResp.totalLoaded}건 · 매칭 {searchResp.totalMatched}건 ({searchResp.elapsedSeconds}초)
              </span>
              {Object.entries(searchResp.categoryCounts).map(([k, v]) => (
                <span key={k} className="pill">{k}: {v}</span>
              ))}
            </div>
          )}

          <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: '1fr 370px', gap: 10 }}>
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
                  {!searchResp ? (
                    <tr>
                      <td colSpan={8} style={{ textAlign: 'center', color: 'var(--muted)', padding: 36 }}>
                        검색 조건을 입력하고 [조회]를 실행하세요. (검색어 공란 시 선택한 고객사의 전체 객체가 표시됩니다.)
                      </td>
                    </tr>
                  ) : searchResp.items.length === 0 ? (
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
                        onClick={() => setSelectedItem(item)}
                        style={{ cursor: 'pointer' }}
                      >
                        <td><span className={`pill ${item.source === 'DialPlan' ? 'warn' : 'ok'}`}>{item.source}</span></td>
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

            {/* Detail Inspector */}
            <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10, overflow: 'auto' }}>
              <div className="block-header" style={{ marginBottom: 0 }}>
                <span className="block-title">상세 속성 · 연관 관계</span>
                {selectedItem?.dbid && <span className="chip mono">DBID #{selectedItem.dbid}</span>}
              </div>

              {!selectedItem ? (
                <div style={{ color: 'var(--muted)', padding: 20, textAlign: 'center' }}>
                  좌측 표에서 항목을 클릭하면 상세 속성이 표시됩니다.
                </div>
              ) : (
                <>
                  <div style={{ fontSize: 13, fontWeight: 700 }}>
                    [{selectedItem.subType}] {selectedItem.name}
                  </div>
                  <div className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>
                    {selectedItem.folderPath}
                  </div>

                  {selectedItem.relations && selectedItem.relations.length > 0 && (
                    <div>
                      <div className="field-label">연관 객체 (클릭 시 재검색)</div>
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
                </>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* CENTER AUDIT */
        <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 10, padding: 12 }}>
          <div className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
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

          <div className="segmented" style={{ alignSelf: 'flex-start' }}>
            <button className={`segmented-btn ${auditTab === 'issues' ? 'active' : ''}`} onClick={() => setAuditTab('issues')}>
              이상 · 누락 내역 ({filteredIssues.length})
            </button>
            <button className={`segmented-btn ${auditTab === 'pairs' ? 'active' : ''}`} onClick={() => setAuditTab('pairs')}>
              DN↔Place · Login↔ACD 페어 ({filteredPairs.length})
            </button>
            <button className={`segmented-btn ${auditTab === 'summary' ? 'active' : ''}`} onClick={() => setAuditTab('summary')}>
              고객사별 현황 ({filteredSummaries.length})
            </button>
          </div>

          <div className="table-wrap" style={{ flex: 1 }}>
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
                  {filteredPairs.map((pr, idx) => (
                    <tr key={idx}>
                      <td>{pr.kind}</td>
                      <td>{pr.customer}</td>
                      <td className="mono" style={{ fontWeight: 700 }}>{pr.number}</td>
                      <td><span className={`pill ${pr.primaryExists ? 'ok' : 'err'}`}>{pr.primaryExists ? '존재' : '누락'}</span></td>
                      <td><span className={`pill ${pr.secondaryExists ? 'ok' : 'err'}`}>{pr.secondaryExists ? '존재' : '누락'}</span></td>
                      <td>{pr.linkedInfo}</td>
                      <td><span className={`pill ${pr.status === 'OK' ? 'ok' : pr.status === 'WARN' ? 'warn' : 'err'}`}>{pr.status}</span></td>
                      <td>{pr.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <table className="data-table centered">
                <thead>
                  <tr>
                    <th>고객사</th><th>위치</th><th>AgentDN</th><th>Place</th><th>Login</th>
                    <th>ACDPos</th><th>Person</th><th>RSI</th><th>폴더상태</th><th>이슈</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredSummaries.map((s, idx) => (
                    <tr key={idx}>
                      <td style={{ fontWeight: 700 }}>{s.customer}</td>
                      <td>{s.floor || '-'}</td>
                      <td className="mono">{s.agentDnCount}</td>
                      <td className="mono">{s.placeCount}</td>
                      <td className="mono">{s.agentLoginCount}</td>
                      <td className="mono">{s.acdPosCount}</td>
                      <td className="mono">{s.personCount}</td>
                      <td className="mono">{s.rsiCount}</td>
                      <td><span className={`pill ${s.foldersOk ? 'ok' : 'err'}`}>{s.foldersOk ? '정상' : '누락'}</span></td>
                      <td><span className={`pill ${s.issueCount > 0 ? 'warn' : 'ok'}`}>{s.issueCount}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
