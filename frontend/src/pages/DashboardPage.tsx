import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Cpu,
  History,
  LayoutDashboard,
  ScrollText,
  Search,
  ServerCog,
  ShieldAlert,
  ShieldCheck,
  Table2,
  Users,
} from 'lucide-react';
import { api, subscribeCcpStream } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { AuditLogRowDto, CcpSummaryResponse, CustomerDto, NavTabId } from '../types/portal';
import { UserPreferences } from '../utils/userPrefs';

export interface LookupSearchBridge {
  query: string;
  customerName: string;
  sourceMode: 'ALL' | 'CONFIG' | 'DIALPLAN';
  nonce: number;
}

interface Props {
  customers: CustomerDto[];
  prefs: UserPreferences;
  permissions: Record<string, boolean>;
  onNavigate: (tab: NavTabId) => void;
  onGlobalSearch: (req: LookupSearchBridge) => void;
}

export const DashboardPage: React.FC<Props> = ({
  customers,
  prefs,
  permissions,
  onNavigate,
  onGlobalSearch,
}) => {
  const { user } = useAuth();
  const realRole = (user?.role || 'VIEWER').toUpperCase();
  const isAdmin = realRole === 'ADMIN';
  const can = (perm: string) => isAdmin || Boolean(permissions[perm]);

  // Admin can preview what OPERATOR / STAFF / VIEWER dashboards look like
  const [previewRole, setPreviewRole] = useState<'ADMIN' | 'OPERATOR' | 'STAFF' | 'VIEWER'>(
    realRole === 'ADMIN'
      ? 'ADMIN'
      : realRole === 'OPERATOR'
        ? 'OPERATOR'
        : realRole === 'STAFF'
          ? 'STAFF'
          : 'VIEWER'
  );

  // Hero Top Unified Search State
  const [query, setQuery] = useState('');
  const [custFilter, setCustFilter] = useState('전체');
  const [sourceMode, setSourceMode] = useState<'ALL' | 'CONFIG' | 'DIALPLAN'>('ALL');

  // Lightweight live DB stats & Live CCP StatServer summary
  const [centerStats, setCenterStats] = useState({ active: 0, test: 0, closed: 0, lines: 0 });
  const [snapCount, setSnapCount] = useState<number>(0);
  const [freeEntitiesCount, setFreeEntitiesCount] = useState<number>(0);
  const [recentAudits, setRecentAudits] = useState<AuditLogRowDto[]>([]);
  const [ccpSummary, setCcpSummary] = useState<CcpSummaryResponse | null>(null);

  useEffect(() => {
    if (isAdmin || permissions['dialplan.read']) {
      api
        .loadDialPlan()
        .then((d) => {
          const cs = d.centers || [];
          setCenterStats({
            active: cs.filter((c) => c.status === 'active').length,
            test: cs.filter((c) => c.status === 'test').length,
            closed: cs.filter((c) => c.status === 'closed').length,
            lines: cs.reduce((acc, c) => acc + (c.lines?.length || 0), 0),
          });
        })
        .catch(() => {});

      api
        .emptyNumbers()
        .then((e) => setFreeEntitiesCount((e.freeEntityNumbers || []).length))
        .catch(() => {});
    }

    if (isAdmin || permissions['snapshots.read']) {
      api
        .listSnapshots()
        .then((s) => setSnapCount(s.totalCount || 0))
        .catch(() => {});
    }

    if (isAdmin || permissions['audit']) {
      api
        .queryAuditLogs({ page: 0, size: 6 })
        .then((a) => setRecentAudits(a.items || []))
        .catch(() => {});
    }
  }, [isAdmin, permissions]);

  useEffect(() => {
    if (!can('ccp') && !can('dashboard')) return;
    api.getCcpSummary().then(setCcpSummary).catch(() => {});
    const stop = subscribeCcpStream('', (ev) => {
      if (ev.summary) setCcpSummary(ev.summary);
    });
    return stop;
  }, [isAdmin, permissions]);

  const submitSearch = (e: React.FormEvent) => {
    e.preventDefault();
    onGlobalSearch({
      query: query.trim(),
      customerName: custFilter,
      sourceMode,
      nonce: Date.now(),
    });
  };

  const ccpByCustomer = useMemo(() => {
    const m = new Map<string, CcpSummaryResponse['centers'][number]>();
    (ccpSummary?.centers || []).forEach((c) => m.set(c.customerName, c));
    return m;
  }, [ccpSummary]);

  const managerCenter = useMemo(() => {
    const assigned = user?.assignedCustomers?.[0] || prefs.ccpSelectedCustomer;
    if (assigned && ccpByCustomer.has(assigned)) return ccpByCustomer.get(assigned)!;
    return ccpSummary?.centers?.[0] || null;
  }, [user, prefs.ccpSelectedCustomer, ccpByCustomer, ccpSummary]);

  const gt = ccpSummary?.globalTotals;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'auto', padding: 14, gap: 14 }}>
      {/* TOP HERO UNIFIED SEARCH BAR (or compact scope header for Staff without global lookup) */}
      <form
        onSubmit={submitSearch}
        className="card"
        style={{
          padding: '16px 18px',
          borderColor: 'var(--primary)',
          background: 'var(--surface)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: can('lookup') ? 10 : 0, flexWrap: 'wrap', gap: 8 }}>
          <div className="block-title-group">
            <LayoutDashboard size={17} style={{ color: 'var(--primary)' }} />
            <span style={{ fontSize: 15, fontWeight: 800 }}>
              {can('lookup') ? '통합 검색 · 빠른 진입' : '소속 센터 운영 대시보드'}
            </span>
            <span className="block-subtitle">
              {can('lookup')
                ? '내선번호, Login-ID, 상담사명, 대표번호, 착신번호, Entity NO 즉시 조회'
                : user?.assignedCustomers?.length
                  ? `소속 센터: ${user.assignedCustomers.join(', ')}`
                  : '소속 센터 실시간 현황 및 허용 기능 바로가기'}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="chip">{previewRole} 대시보드</span>
            {isAdmin && (
              <div className="segmented" title="관리자 레이아웃 미리보기">
                {(['ADMIN', 'OPERATOR', 'STAFF', 'VIEWER'] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    className={`segmented-btn ${previewRole === r ? 'active' : ''}`}
                    onClick={() => setPreviewRole(r)}
                  >
                    {r} 뷰
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {can('lookup') && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <div className="segmented">
              {(['ALL', 'CONFIG', 'DIALPLAN'] as const).map((sm) => (
                <button
                  key={sm}
                  type="button"
                  className={`segmented-btn ${sourceMode === sm ? 'active' : ''}`}
                  onClick={() => setSourceMode(sm)}
                >
                  {sm === 'ALL' ? '전체' : sm === 'CONFIG' ? 'Config' : '선번장'}
                </button>
              ))}
            </div>

            <select
              className="select"
              style={{ width: 175 }}
              value={custFilter}
              onChange={(e) => setCustFilter(e.target.value)}
            >
              <option value="전체">전체 고객사</option>
              {customers.map((c) => (
                <option key={c.name} value={c.name}>{c.name}</option>
              ))}
            </select>

            <div style={{ position: 'relative', flex: 1, minWidth: 260 }}>
              <Search size={15} style={{ position: 'absolute', left: 11, top: 9, color: 'var(--muted)' }} />
              <input
                className="input"
                style={{ paddingLeft: 34, height: 34, fontSize: 13 }}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="번호·이름·센터명 입력 후 Enter (예: 31001, 더본, PTEST)"
              />
            </div>

            <button type="submit" className="btn primary" style={{ height: 34, padding: '0 16px' }}>
              <Search size={14} /> 통합 검색
            </button>
          </div>
        )}
      </form>

      {/* ROLE-SPECIFIC DASHBOARD SECTIONS */}
      {previewRole === 'ADMIN' && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(140px, 1fr))', gap: 10 }}>
            <div className="kpi-card">
              <span className="kpi-label">운영 중 센터 (선번장)</span>
              <span className="kpi-value">{centerStats.active}</span>
              <span style={{ fontSize: 11, color: 'var(--muted)' }}>
                테스트 {centerStats.test} · 종료 {centerStats.closed} · 회선 {centerStats.lines}
              </span>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">Config 고객사 카탈로그</span>
              <span className="kpi-value">{customers.length}</span>
              <span style={{ fontSize: 11, color: 'var(--muted)' }}>PostgreSQL 동기화</span>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">보관 Config 스냅샷</span>
              <span className="kpi-value">{snapCount}</span>
              <span style={{ fontSize: 11, color: 'var(--muted)' }}>비교 / 시점 복구 가능</span>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">미할당 Entity NO</span>
              <span className="kpi-value">{freeEntitiesCount}</span>
              <span style={{ fontSize: 11, color: 'var(--muted)' }}>10 ~ 150 대역 가용</span>
            </div>
            <div className="kpi-card" style={{ cursor: 'pointer' }} onClick={() => onNavigate('ccp')}>
              <span className="kpi-label">실시간 CCP 관제</span>
              <span className="kpi-value" style={{ color: ccpSummary?.statServerConnected ? 'var(--oxe)' : 'var(--muted)' }}>
                {ccpSummary?.statServerConnected ? `대기 ${gt?.totalWaitingCalls ?? 0}콜` : '오프라인'}
              </span>
              <span style={{ fontSize: 11, color: 'var(--muted)' }}>
                {ccpSummary?.statServerConnected
                  ? `로그인 ${gt?.totalLoggedInAgents ?? 0} · 통화 ${gt?.totalOnCallAgents ?? 0} · 경보 ${gt?.alertCentersCount ?? 0}`
                  : 'Stat Server 연결 대기'}
              </span>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1.25fr 1fr', gap: 12 }}>
            <div className="card">
              <div className="block-header">
                <div className="block-title-group">
                  <ScrollText size={15} />
                  <span className="block-title">최근 운영 감사 이력 (ADMIN)</span>
                </div>
                <button className="btn xs" onClick={() => onNavigate('audit')}>
                  전체 보기 <ArrowRight size={11} />
                </button>
              </div>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr><th>일시</th><th>작업자</th><th>액션</th><th>대상</th><th>내용</th></tr>
                  </thead>
                  <tbody>
                    {recentAudits.length === 0 ? (
                      <tr><td colSpan={5} style={{ textAlign: 'center', color: 'var(--muted)' }}>최근 로그 없음</td></tr>
                    ) : (
                      recentAudits.map((a) => (
                        <tr key={a.id}>
                          <td className="mono" style={{ fontSize: 11 }}>{a.createdAt}</td>
                          <td className="mono" style={{ fontWeight: 700 }}>{a.operatorUsername}</td>
                          <td><span className="chip">{a.action}</span></td>
                          <td>{a.target}</td>
                          <td style={{ fontSize: 11.5 }}>{a.detail}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="card">
                <div className="block-header">
                  <div className="block-title-group">
                    <ShieldCheck size={15} />
                    <span className="block-title">관리자 빠른 이동</span>
                  </div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <button className="btn" onClick={() => onNavigate('admin-users')}><Users size={14} /> 계정 · 권한 관리</button>
                  <button className="btn" onClick={() => onNavigate('admin-infra')}><ServerCog size={14} /> 인프라 · Config 설정</button>
                  <button className="btn" onClick={() => onNavigate('snapshots')}><History size={14} /> 스냅샷 · 복구</button>
                  <button className="btn" onClick={() => onNavigate('lookup')}><ShieldAlert size={14} /> 정합성 감사</button>
                </div>
              </div>

              <div className="card" style={{ flex: 1 }}>
                <div className="block-header">
                  <div className="block-title-group">
                    <Activity size={15} style={{ color: 'var(--oxe)' }} />
                    <span className="block-title">전체 센터 실시간 요약 위젯</span>
                    <span className={`pill ${ccpSummary?.statServerConnected ? 'ok' : 'warn'}`}>
                      {ccpSummary?.statServerConnected ? 'StatServer 연동됨' : '미연결'}
                    </span>
                  </div>
                  <button className="btn xs oxe" onClick={() => onNavigate('ccp')}>CCP 이동</button>
                </div>
                {!gt ? (
                  <div style={{ fontSize: 12, color: 'var(--muted)' }}>Stat Server 데이터 수신 대기 중...</div>
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8, fontSize: 12 }}>
                    <div style={{ padding: 8, borderRadius: 6, background: 'var(--surface-alt)', border: '1px solid var(--border)' }}>
                      <div className="muted" style={{ fontSize: 11 }}>대기호 / 최장</div>
                      <div className="mono" style={{ fontSize: 15, fontWeight: 800 }}>
                        {gt.totalWaitingCalls}콜 ({gt.maxWaitTimeSec}s)
                      </div>
                    </div>
                    <div style={{ padding: 8, borderRadius: 6, background: 'var(--surface-alt)', border: '1px solid var(--border)' }}>
                      <div className="muted" style={{ fontSize: 11 }}>로그인 / 대기 / 통화</div>
                      <div className="mono" style={{ fontSize: 15, fontWeight: 800 }}>
                        {gt.totalLoggedInAgents} / {gt.totalWaitAgents} / {gt.totalOnCallAgents}
                      </div>
                    </div>
                    <div style={{ padding: 8, borderRadius: 6, background: 'var(--surface-alt)', border: '1px solid var(--border)' }}>
                      <div className="muted" style={{ fontSize: 11 }}>금일 인입 / 응답</div>
                      <div className="mono" style={{ fontSize: 15, fontWeight: 800 }}>
                        {gt.totalEnteredCalls} / {gt.totalAnsweredCalls}
                      </div>
                    </div>
                    <div style={{ padding: 8, borderRadius: 6, background: 'var(--surface-alt)', border: '1px solid var(--border)' }}>
                      <div className="muted" style={{ fontSize: 11 }}>평균 SLA / 경보</div>
                      <div className="mono" style={{ fontSize: 15, fontWeight: 800 }}>
                        {gt.avgSlaPercent}% ({gt.alertCentersCount}센터)
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </>
      )}

      {previewRole === 'OPERATOR' && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <div className="card">
            <div className="block-header">
              <div className="block-title-group">
                <Cpu size={15} />
                <span className="block-title">운영자 주요 작업 (OPERATOR)</span>
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              {can('provision.read') && (
                <button className="btn primary" onClick={() => onNavigate('provision')}><Cpu size={14} /> 내선 · CTI 작업</button>
              )}
              {can('person.manage') && (
                <button className="btn" onClick={() => onNavigate('person')}><Users size={14} /> Person 일괄 관리</button>
              )}
              {can('agentgroup.manage') && (
                <button className="btn" onClick={() => onNavigate('agent-groups')}><Users size={14} /> Agent Group 배정</button>
              )}
              {can('dialplan.read') && (
                <button className="btn" onClick={() => onNavigate('dialplan')}><Table2 size={14} /> 선번장 열기</button>
              )}
              {can('lookup') && (
                <button className="btn" onClick={() => onNavigate('lookup')}><Search size={14} /> 통합 조회 · 감사</button>
              )}
              {can('person.temp_grant') && (
                <button className="btn oxe" onClick={() => onNavigate('admin-requests')}><ShieldCheck size={14} /> 임시 권한 요청 관리</button>
              )}
            </div>
          </div>

          <div className="card">
            <div className="block-header">
              <div className="block-title-group">
                <span className="block-accent" />
                <span className="block-title">내 관심 고객사 실시간 현황</span>
                <span className="pill ok">DB 계정 동기화됨</span>
              </div>
            </div>
            {prefs.favoriteCustomers.length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                우측 상단 <strong>개인 설정(⚙️)</strong> 에서 내 관심 고객사를 등록하면 담당 센터의 실시간 상담 지표가 이곳에 표시됩니다.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {prefs.favoriteCustomers.map((fc) => {
                  const cs = ccpByCustomer.get(fc);
                  return (
                    <div
                      key={fc}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '6px 10px',
                        borderRadius: 6,
                        background: 'var(--surface-alt)',
                        border: '1px solid var(--border)',
                        fontSize: 12,
                      }}
                    >
                      <strong>{fc}</strong>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                        {cs && (
                          <span className="mono" style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                            대기콜 {cs.waitingCalls} · 대기 {cs.waitAgents}명 · 통화 {cs.onCallAgents}명 · SLA {cs.slaPercent}%
                          </span>
                        )}
                        <button
                          className="btn xs"
                          onClick={() => onGlobalSearch({ query: '', customerName: fc, sourceMode: 'ALL', nonce: Date.now() })}
                        >
                          통합조회
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {previewRole === 'STAFF' && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <div className="card">
            <div className="block-header">
              <div className="block-title-group">
                <Activity size={15} style={{ color: 'var(--oxe)' }} />
                <span className="block-title">
                  소속 센터 실시간 CCP ({managerCenter?.customerName || user?.assignedCustomers?.[0] || '미지정'})
                </span>
                <span className={`pill ${ccpSummary?.statServerConnected ? 'ok' : 'warn'}`}>
                  {ccpSummary?.statServerConnected ? '실시간 연동됨' : '대기'}
                </span>
              </div>
              {can('ccp') && (
                <button className="btn sm oxe" onClick={() => onNavigate('ccp')}>실시간 CCP 열기</button>
              )}
            </div>
            {managerCenter ? (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8, fontSize: 12 }}>
                <div><div className="field-label">대기호</div><div className="mono" style={{ fontSize: 18, fontWeight: 800 }}>{managerCenter.waitingCalls}</div></div>
                <div><div className="field-label">대기 상담사</div><div className="mono" style={{ fontSize: 18, fontWeight: 800 }}>{managerCenter.waitAgents}</div></div>
                <div><div className="field-label">통화 / 후처리</div><div className="mono" style={{ fontSize: 18, fontWeight: 800 }}>{managerCenter.onCallAgents} / {managerCenter.acwAgents}</div></div>
                <div><div className="field-label">SLA</div><div className="mono" style={{ fontSize: 18, fontWeight: 800 }}>{managerCenter.slaPercent}%</div></div>
              </div>
            ) : (
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                소속 센터 배정 정보 또는 Stat Server 연결 상태를 확인하세요.
              </div>
            )}
          </div>

          <div className="card">
            <div className="block-header">
              <div className="block-title-group">
                <Users size={15} style={{ color: 'var(--primary)' }} />
                <span className="block-title">센터 매니저 작업 바로가기 (STAFF)</span>
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                {(can('person.read') || can('person.manage')) && (
                  <button className="btn primary" onClick={() => onNavigate('person')}>
                    <Users size={14} /> 소속 센터 Person 확인
                  </button>
                )}
                {can('agentgroup.manage') && (
                  <button className="btn oxe" onClick={() => onNavigate('agent-groups')}>
                    <Users size={14} /> Agent Group 배정
                  </button>
                )}
              </div>
              <div style={{ fontSize: 12, color: 'var(--muted)', lineHeight: 1.6 }}>
                <div>• Person 정보는 확인 전용이며, First Name / User Name 수정이 필요할 경우 임시 권한을 요청해 승인을 받을 수 있습니다.</div>
                {!can('agentgroup.manage') && (
                  <div>• Agent Group 배정 기능은 기본적으로 꺼져 있으며, 관리자 계정 설정에서 허용 시 접근 가능합니다.</div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {previewRole === 'VIEWER' && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <div className="card">
            <div className="block-header">
              <div className="block-title-group">
                <Activity size={15} style={{ color: 'var(--oxe)' }} />
                <span className="block-title">
                  센터장 실시간 CCP ({managerCenter?.customerName || '전체'})
                </span>
                <span className={`pill ${ccpSummary?.statServerConnected ? 'ok' : 'warn'}`}>
                  {ccpSummary?.statServerConnected ? '실시간 연동됨' : '대기'}
                </span>
              </div>
              <button className="btn sm oxe" onClick={() => onNavigate('ccp')}>실시간 CCP 열기</button>
            </div>
            {managerCenter ? (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8, fontSize: 12 }}>
                <div><div className="field-label">대기호</div><div className="mono" style={{ fontSize: 18, fontWeight: 800 }}>{managerCenter.waitingCalls}</div></div>
                <div><div className="field-label">대기 상담사</div><div className="mono" style={{ fontSize: 18, fontWeight: 800 }}>{managerCenter.waitAgents}</div></div>
                <div><div className="field-label">통화 / 후처리</div><div className="mono" style={{ fontSize: 18, fontWeight: 800 }}>{managerCenter.onCallAgents} / {managerCenter.acwAgents}</div></div>
                <div><div className="field-label">SLA</div><div className="mono" style={{ fontSize: 18, fontWeight: 800 }}>{managerCenter.slaPercent}%</div></div>
              </div>
            ) : (
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                담당 센터 배정 정보 또는 Stat Server 연결 상태를 확인하세요.
              </div>
            )}
          </div>

          <div className="card">
            <div className="block-header">
              <div className="block-title-group">
                <Table2 size={15} />
                <span className="block-title">운영 센터 · 선번장 읽기 전용 현황</span>
              </div>
              <button className="btn sm" onClick={() => onNavigate('dialplan')}>선번장 조회</button>
            </div>
            <div style={{ fontSize: 12.5, lineHeight: 1.8 }}>
              <div>• 현재 운영 중 센터: <strong>{centerStats.active}</strong>개 (전체 회선 {centerStats.lines}건)</div>
              <div>• Config 고객사: <strong>{customers.length}</strong>개</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
