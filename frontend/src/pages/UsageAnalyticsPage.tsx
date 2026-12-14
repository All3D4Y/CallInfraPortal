import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  BarChart3,
  Building2,
  Check,
  Clock,
  Copy,
  Download,
  Layers,
  Loader2,
  Monitor,
  RefreshCw,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { api } from '../api/client';
import { SegmentedTabs } from '../components/SegmentedTabs';
import { useToast } from '../components/Toast';
import { ActiveSessionsModal } from '../components/modals/ActiveSessionsModal';
import {
  ActiveSessionsResponse,
  UsageDailyTrendRow,
  UsageRoleScope,
  UsageSummaryResponse,
} from '../types/portal';

interface Props {
  onBack?: () => void;
}

type PeriodPreset = '7d' | '30d' | '90d' | 'custom';
type TrendMetric = 'ccp' | 'users';
type DetailTab = 'centers' | 'users';

function toLocalDateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function daysAgoStr(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return toLocalDateStr(d);
}

function formatDurationKo(minutes: number): string {
  const rounded = Math.round(minutes);
  if (rounded <= 0) return '0분';
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  if (h === 0) return `${m}분`;
  if (m === 0) return `${h}시간`;
  return `${h}시간 ${m}분`;
}

function formatHoursCompact(minutes: number): string {
  if (minutes <= 0) return '0h';
  if (minutes < 60) return `${Math.round(minutes)}m`;
  return `${(minutes / 60).toFixed(1)}h`;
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

function modeBarColor(mode: string): string {
  if (mode === 'CCP_PIP') return 'var(--primary)';
  if (mode === 'CCP_WIDGET') return '#7c3aed';
  if (mode === 'CCP_TAB') return 'var(--ok, #16a34a)';
  return 'var(--muted)';
}

export const UsageAnalyticsPage: React.FC<Props> = ({ onBack }) => {
  const { notify } = useToast();

  const [roleScope, setRoleScope] = useState<UsageRoleScope>('STAFF');
  const [preset, setPreset] = useState<PeriodPreset>('30d');
  const [fromDate, setFromDate] = useState<string>(() => daysAgoStr(29));
  const [toDate, setToDate] = useState<string>(() => toLocalDateStr(new Date()));
  const [customerFilter, setCustomerFilter] = useState<string>('');

  const [data, setData] = useState<UsageSummaryResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [exporting, setExporting] = useState<boolean>(false);
  const [copiedSummary, setCopiedSummary] = useState<boolean>(false);
  const [activeSessions, setActiveSessions] = useState<ActiveSessionsResponse | null>(null);
  const [sessionsModalOpen, setSessionsModalOpen] = useState<boolean>(false);

  const [trendMetric, setTrendMetric] = useState<TrendMetric>('ccp');
  const [detailTab, setDetailTab] = useState<DetailTab>('centers');
  const [hoveredDay, setHoveredDay] = useState<UsageDailyTrendRow | null>(null);
  const [hoveredHour, setHoveredHour] = useState<number | null>(null);

  const applyPreset = (next: PeriodPreset) => {
    setPreset(next);
    const today = toLocalDateStr(new Date());
    if (next === '7d') {
      setFromDate(daysAgoStr(6));
      setToDate(today);
    } else if (next === '30d') {
      setFromDate(daysAgoStr(29));
      setToDate(today);
    } else if (next === '90d') {
      setFromDate(daysAgoStr(89));
      setToDate(today);
    }
  };

  const loadSummary = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getUsageSummary({
        fromDate,
        toDate,
        roleScope,
        customer: customerFilter || undefined,
      });
      setData(res);
      // If CCP duration has not accumulated yet in this range while logins/active users exist, show users trend automatically
      if (res.kpi.totalCcpMinutes === 0 && res.kpi.totalLoginCount > 0) {
        setTrendMetric('users');
      }
    } catch (e: any) {
      notify(e?.message || '활용 통계 조회에 실패했습니다.', 'err');
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate, roleScope, customerFilter, notify]);

  const loadLiveSessions = useCallback(async () => {
    try {
      const live = await api.getActiveSessions();
      setActiveSessions(live);
    } catch {
      // ignore transient errors
    }
  }, []);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  useEffect(() => {
    void loadLiveSessions();
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadLiveSessions();
      }
    }, 20_000);
    return () => window.clearInterval(id);
  }, [loadLiveSessions]);

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      await api.exportUsageCsv({
        fromDate,
        toDate,
        roleScope,
        customer: customerFilter || undefined,
      });
      notify('활용 통계 리포트 CSV를 다운로드했습니다.', 'ok');
    } catch (e: any) {
      notify(e?.message || 'CSV 내보내기에 실패했습니다.', 'err');
    } finally {
      setExporting(false);
    }
  };

  const handleCopyExecutiveSummary = async () => {
    if (!data) return;
    const k = data.kpi;
    const scopeName =
      roleScope === 'STAFF'
        ? '센터 매니저(STAFF)'
        : roleScope === 'NON_ADMIN'
          ? '실무자(ADMIN 제외)'
          : '전체 계정';
    const centerLabel = data.customerFilter ? ` / ${data.customerFilter}` : '';
    const lines = [
      `[TelOps 활용 성과 요약] (${data.fromDate} ~ ${data.toDate} · ${scopeName}${centerLabel})`,
      `- 활성 사용자: ${k.activeUsers}/${k.registeredUsers}명 (채택률 ${k.adoptionRatePercent}%, 재방문율 ${k.retentionRatePercent}%, 일평균 DAU ${k.avgDau}명)`,
      `- CCP 실시간 모니터링: 누적 ${formatDurationKo(k.totalCcpMinutes)} (인당 일평균 ${formatDurationKo(k.avgDailyCcpMinutesPerUser)}, CCP 활성 ${k.ccpActiveUsers}명)`,
      `- 경량 위젯 채택: PiP·독립 위젯 비중 ${k.pipWidgetSharePercent}%`,
      `- 스트림 안정성: ${k.streamSampleCount > 0 ? `${k.streamUptimePercent}% (${k.streamSampleCount}건 기준)` : '수집 대기'}`,
      `- 포탈 활용: 로그인 ${k.totalLoginCount}회, 기능 이벤트 ${k.featureEventCount}건, 셀프서비스/작업 ${k.selfServiceActionCount}건${
        k.editRequestTotal > 0
          ? ` (임시권한 승인 ${k.editRequestApproved}/${k.editRequestTotal}건${k.editRequestAvgLeadMinutes >= 0 ? `, 평균 ${k.editRequestAvgLeadMinutes}분` : ''})`
          : ''
      }`,
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedSummary(true);
      notify('보고서 요약 문구를 클립보드에 복사했습니다.', 'ok');
      window.setTimeout(() => setCopiedSummary(false), 2000);
    } catch {
      notify('클립보드 복사에 실패했습니다.', 'warn');
    }
  };

  const modeMinutes = useMemo(() => {
    const map = { pip: 0, widget: 0, tab: 0, portal: 0 };
    (data?.modeBreakdown || []).forEach((m) => {
      if (m.mode === 'CCP_PIP') map.pip = m.minutes;
      else if (m.mode === 'CCP_WIDGET') map.widget = m.minutes;
      else if (m.mode === 'CCP_TAB') map.tab = m.minutes;
      else if (m.mode === 'PORTAL_ACTIVE') map.portal = m.minutes;
    });
    return map;
  }, [data]);

  const dailyRows = data?.dailyTrend || [];
  const maxDailyCcpMin = useMemo(() => {
    let m = 0;
    for (const d of dailyRows) {
      const tot = d.ccpPipMinutes + d.ccpWidgetMinutes + d.ccpTabMinutes;
      if (tot > m) m = tot;
    }
    return Math.max(m, 1);
  }, [dailyRows]);

  const maxDailyUsers = useMemo(() => {
    let m = 0;
    for (const d of dailyRows) {
      const v = Math.max(d.activeUsers, d.loginCount);
      if (v > m) m = v;
    }
    return Math.max(m, 1);
  }, [dailyRows]);

  const hourlyRows = data?.hourlyDistribution || [];
  const maxHourlyVal = useMemo(() => {
    let m = 0;
    for (const h of hourlyRows) {
      if (h.userDays > m) m = h.userDays;
    }
    return Math.max(m, 1);
  }, [hourlyRows]);

  const topFeatures = useMemo(() => (data?.featureBreakdown || []).slice(0, 8), [data]);
  const maxFeatureCount = useMemo(
    () => Math.max(1, ...topFeatures.map((f) => f.count)),
    [topFeatures]
  );

  const kpi = data?.kpi;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      <div className="sub-header">
        <div className="block-title-group">
          {onBack && (
            <button type="button" className="btn xs" onClick={onBack}>
              <ArrowLeft size={12} /> 포탈 관리
            </button>
          )}
          <span className="block-title">활용 통계</span>
          {data && (
            <span className="chip mono">
              {data.fromDate} ~ {data.toDate} ({data.daysInRange}일)
            </span>
          )}
          <button
            type="button"
            className={`live-session-chip${(activeSessions?.totalCount ?? 0) === 0 ? ' is-empty' : ''}`}
            onClick={() => setSessionsModalOpen(true)}
          >
            <span className={`live-session-dot ${(activeSessions?.totalCount ?? 0) > 0 ? 'is-online' : ''}`} />
            <span className="mono">현재 접속 {activeSessions?.totalCount ?? 0}명</span>
            {activeSessions && activeSessions.ccpCount > 0 && (
              <span className="mono" style={{ opacity: 0.82 }}>· CCP {activeSessions.ccpCount}</span>
            )}
          </button>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn sm"
            disabled={!data || loading}
            onClick={handleCopyExecutiveSummary}
          >
            {copiedSummary ? <Check size={13} /> : <Copy size={13} />}
            <span>{copiedSummary ? '복사됨' : '보고서 요약 복사'}</span>
          </button>
          <button
            type="button"
            className="btn sm primary"
            disabled={!data || exporting}
            onClick={handleExportCsv}
          >
            <Download size={13} />
            <span>{exporting ? '생성 중...' : 'CSV 내보내기'}</span>
          </button>
          <button
            type="button"
            className="btn sm"
            disabled={loading}
            onClick={() => {
              void loadSummary();
              void loadLiveSessions();
            }}
          >
            <RefreshCw size={13} className={loading ? 'spin' : undefined} />
            <span>새로고침</span>
          </button>
        </div>
      </div>

      <div className="portal-page-viewport is-scroll">
        <div className="portal-page-shell" style={{ gap: 12, paddingBottom: 12, flexShrink: 0 }}>
          {/* Compact Filter Bar */}
          <div className="card" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <SegmentedTabs<UsageRoleScope>
                value={roleScope}
                onChange={setRoleScope}
                ariaLabel="대상 역할 범위"
                items={[
                  { value: 'STAFF', label: '매니저 (STAFF)' },
                  { value: 'NON_ADMIN', label: '실무자 (ADMIN 제외)' },
                  { value: 'ALL', label: '전체 계정' },
                ]}
              />

              <SegmentedTabs<PeriodPreset>
                value={preset}
                onChange={applyPreset}
                ariaLabel="조회 기간"
                items={[
                  { value: '7d', label: '7일' },
                  { value: '30d', label: '30일' },
                  { value: '90d', label: '90일' },
                  { value: 'custom', label: '직접' },
                ]}
              />

              {preset === 'custom' && (
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <input
                    type="date"
                    className="input sm mono"
                    style={{ width: 136 }}
                    value={fromDate}
                    onChange={(e) => setFromDate(e.target.value)}
                  />
                  <span style={{ color: 'var(--muted)', fontSize: 12 }}>~</span>
                  <input
                    type="date"
                    className="input sm mono"
                    style={{ width: 136 }}
                    value={toDate}
                    onChange={(e) => setToDate(e.target.value)}
                  />
                </div>
              )}

              <select
                className="select sm"
                style={{ width: 175 }}
                value={customerFilter}
                onChange={(e) => setCustomerFilter(e.target.value)}
              >
                <option value="">전체 센터</option>
                {(data?.availableCustomers || []).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            {data?.generatedAt && (
              <span className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>
                집계 {data.generatedAt}
              </span>
            )}
          </div>

          {loading && !data ? (
            <div className="card" style={{ padding: 48, textAlign: 'center', color: 'var(--muted)' }}>
              <Loader2 size={18} className="spin" style={{ verticalAlign: 'middle', marginRight: 8 }} />
              활용 통계 집계 중...
            </div>
          ) : (
            <>
              {/* Top 5 KPI Cards */}
              <div className="usage-kpi-grid">
                <div className="card usage-kpi-card">
                  <div className="usage-kpi-head">
                    <span className="usage-kpi-label">활성 사용자</span>
                    <Users size={15} style={{ color: 'var(--primary)' }} />
                  </div>
                  <div className="usage-kpi-val mono">
                    {kpi?.activeUsers ?? 0}
                    <span className="usage-kpi-unit"> / {kpi?.registeredUsers ?? 0}명</span>
                  </div>
                  <div className="usage-kpi-meta">
                    <span className="pill ok mono">채택 {kpi?.adoptionRatePercent ?? 0}%</span>
                    <span className="mono">일평균 DAU {kpi?.avgDau ?? 0}명</span>
                  </div>
                </div>

                <div className="card usage-kpi-card">
                  <div className="usage-kpi-head">
                    <span className="usage-kpi-label">CCP 누적 가동</span>
                    <Clock size={15} style={{ color: 'var(--primary)' }} />
                  </div>
                  <div className="usage-kpi-val mono">
                    {formatDurationKo(kpi?.totalCcpMinutes ?? 0)}
                  </div>
                  <div className="usage-kpi-meta">
                    <span className="pill info mono">
                      인당 일 {formatDurationKo(kpi?.avgDailyCcpMinutesPerUser ?? 0)}
                    </span>
                    <span className="mono">재방문 {kpi?.retentionRatePercent ?? 0}%</span>
                  </div>
                </div>

                <div className="card usage-kpi-card">
                  <div className="usage-kpi-head">
                    <span className="usage-kpi-label">PiP · 위젯 비중</span>
                    <Monitor size={15} style={{ color: '#7c3aed' }} />
                  </div>
                  <div className="usage-kpi-val mono">
                    {kpi?.pipWidgetSharePercent ?? 0}
                    <span className="usage-kpi-unit">%</span>
                  </div>
                  <div className="usage-kpi-meta mono">
                    <span>PiP {formatHoursCompact(modeMinutes.pip)}</span>
                    <span>·</span>
                    <span>위젯 {formatHoursCompact(modeMinutes.widget)}</span>
                    <span>·</span>
                    <span>웹 {formatHoursCompact(modeMinutes.tab)}</span>
                  </div>
                </div>

                <div className="card usage-kpi-card">
                  <div className="usage-kpi-head">
                    <span className="usage-kpi-label">스트림 가동률</span>
                    <Activity size={15} style={{ color: 'var(--ok, #16a34a)' }} />
                  </div>
                  <div className="usage-kpi-val mono">
                    {kpi && kpi.streamSampleCount > 0 ? (
                      <>
                        {kpi.streamUptimePercent}
                        <span className="usage-kpi-unit">%</span>
                      </>
                    ) : (
                      <span style={{ color: 'var(--muted)' }}>-</span>
                    )}
                  </div>
                  <div className="usage-kpi-meta mono">
                    <span>CCP 활성 {kpi?.ccpActiveUsers ?? 0}명</span>
                    <span>·</span>
                    <span>샘플 {kpi?.streamSampleCount ?? 0}건</span>
                  </div>
                </div>

                <div className="card usage-kpi-card">
                  <div className="usage-kpi-head">
                    <span className="usage-kpi-label">셀프서비스 · 활동</span>
                    <ShieldCheck size={15} style={{ color: 'var(--warn, #d97706)' }} />
                  </div>
                  <div className="usage-kpi-val mono">
                    {kpi?.selfServiceActionCount ?? 0}
                    <span className="usage-kpi-unit">건</span>
                  </div>
                  <div className="usage-kpi-meta mono">
                    <span>로그인 {kpi?.totalLoginCount ?? 0}회</span>
                    {kpi && kpi.editRequestTotal > 0 && (
                      <>
                        <span>·</span>
                        <span>
                          승인 {kpi.editRequestApproved}/{kpi.editRequestTotal}
                          {kpi.editRequestAvgLeadMinutes >= 0 ? ` (${kpi.editRequestAvgLeadMinutes}분)` : ''}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* Charts Row: Daily Trend + 24h Distribution */}
              <div className="usage-charts-grid">
                {/* Daily Trend Card */}
                <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                      <BarChart3 size={15} style={{ color: 'var(--primary)' }} />
                      <span style={{ fontWeight: 700, fontSize: 13 }}>일별 추이</span>
                      {hoveredDay && (
                        <span className="chip mono" style={{ fontSize: 11 }}>
                          {hoveredDay.date} ·{' '}
                          {trendMetric === 'ccp'
                            ? `CCP ${formatDurationKo(hoveredDay.ccpPipMinutes + hoveredDay.ccpWidgetMinutes + hoveredDay.ccpTabMinutes)} (인원 ${hoveredDay.ccpUsers}명)`
                            : `활성 ${hoveredDay.activeUsers}명 · 로그인 ${hoveredDay.loginCount}회`}
                        </span>
                      )}
                    </div>
                    <SegmentedTabs<TrendMetric>
                      value={trendMetric}
                      onChange={setTrendMetric}
                      ariaLabel="일별 추이 지표"
                      items={[
                        { value: 'ccp', label: 'CCP 가동시간' },
                        { value: 'users', label: '활성 · 로그인' },
                      ]}
                    />
                  </div>

                  <div className="usage-bar-chart">
                    {dailyRows.map((d) => {
                      const ccpTot = d.ccpPipMinutes + d.ccpWidgetMinutes + d.ccpTabMinutes;
                      const showLabel =
                        dailyRows.length <= 14 ||
                        d === dailyRows[0] ||
                        d === dailyRows[dailyRows.length - 1] ||
                        dailyRows.indexOf(d) % Math.ceil(dailyRows.length / 8) === 0;
                      const pipPct = (d.ccpPipMinutes / maxDailyCcpMin) * 100;
                      const widPct = (d.ccpWidgetMinutes / maxDailyCcpMin) * 100;
                      const tabPct = (d.ccpTabMinutes / maxDailyCcpMin) * 100;
                      const userPct = (d.activeUsers / maxDailyUsers) * 100;
                      const loginPct = (d.loginCount / maxDailyUsers) * 100;

                      return (
                        <div
                          key={d.date}
                          className={`usage-bar-col${hoveredDay?.date === d.date ? ' is-hover' : ''}`}
                          onMouseEnter={() => setHoveredDay(d)}
                          onMouseLeave={() => setHoveredDay(null)}
                        >
                          <div className="usage-bar-track">
                            {trendMetric === 'ccp' ? (
                              ccpTot > 0 && (
                                <div className="usage-bar-stack">
                                  {d.ccpTabMinutes > 0 && (
                                    <div
                                      className="usage-bar-seg"
                                      style={{ height: `${Math.max(tabPct, 3)}%`, background: 'var(--ok, #16a34a)' }}
                                    />
                                  )}
                                  {d.ccpWidgetMinutes > 0 && (
                                    <div
                                      className="usage-bar-seg"
                                      style={{ height: `${Math.max(widPct, 3)}%`, background: '#7c3aed' }}
                                    />
                                  )}
                                  {d.ccpPipMinutes > 0 && (
                                    <div
                                      className="usage-bar-seg"
                                      style={{ height: `${Math.max(pipPct, 3)}%`, background: 'var(--primary)' }}
                                    />
                                  )}
                                </div>
                              )
                            ) : (
                              (d.activeUsers > 0 || d.loginCount > 0) && (
                                <div className="usage-bar-pair">
                                  <div
                                    className="usage-bar-seg"
                                    style={{ height: `${d.activeUsers > 0 ? Math.max(userPct, 5) : 0}%`, background: 'var(--primary)' }}
                                  />
                                  <div
                                    className="usage-bar-seg"
                                    style={{ height: `${d.loginCount > 0 ? Math.max(loginPct, 5) : 0}%`, background: 'color-mix(in srgb, var(--primary) 38%, var(--border))' }}
                                  />
                                </div>
                              )
                            )}
                          </div>
                          <span className="usage-bar-xlabel mono">{showLabel ? d.date.slice(5) : ''}</span>
                        </div>
                      );
                    })}
                  </div>

                  <div className="usage-legend">
                    {trendMetric === 'ccp' ? (
                      <>
                        <span><i style={{ background: 'var(--primary)' }} />항상 위(PiP)</span>
                        <span><i style={{ background: '#7c3aed' }} />독립 위젯</span>
                        <span><i style={{ background: 'var(--ok, #16a34a)' }} />웹 상세</span>
                      </>
                    ) : (
                      <>
                        <span><i style={{ background: 'var(--primary)' }} />활성 사용자(명)</span>
                        <span><i style={{ background: 'color-mix(in srgb, var(--primary) 38%, var(--border))' }} />로그인(회)</span>
                      </>
                    )}
                  </div>
                </div>

                {/* 24h Distribution Card */}
                <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                      <Clock size={15} style={{ color: 'var(--primary)' }} />
                      <span style={{ fontWeight: 700, fontSize: 13 }}>시간대별 활성 분포 (KST)</span>
                    </div>
                    {hoveredHour !== null && hourlyRows[hoveredHour] && (
                      <span className="chip mono" style={{ fontSize: 11 }}>
                        {String(hoveredHour).padStart(2, '0')}시 · CCP {hourlyRows[hoveredHour].ccpUserDays} · 전체 {hourlyRows[hoveredHour].userDays}
                      </span>
                    )}
                  </div>

                  <div className="usage-bar-chart is-hourly">
                    {hourlyRows.map((h) => {
                      const isWorkHour = h.hour >= 9 && h.hour <= 18;
                      const totalPct = h.userDays > 0 ? Math.max(6, (h.userDays / maxHourlyVal) * 100) : 0;
                      const ccpPct = h.ccpUserDays > 0 ? Math.max(6, (h.ccpUserDays / maxHourlyVal) * 100) : 0;
                      return (
                        <div
                          key={h.hour}
                          className={`usage-bar-col${isWorkHour ? ' is-work-hour' : ''}${hoveredHour === h.hour ? ' is-hover' : ''}`}
                          onMouseEnter={() => setHoveredHour(h.hour)}
                          onMouseLeave={() => setHoveredHour(null)}
                        >
                          <div className="usage-bar-track">
                            <div className="usage-hour-overlay">
                              {totalPct > 0 && (
                                <div
                                  className="usage-bar-seg"
                                  style={{
                                    height: `${totalPct}%`,
                                    background: 'color-mix(in srgb, var(--primary) 26%, var(--border))',
                                  }}
                                />
                              )}
                              {ccpPct > 0 && (
                                <div
                                  className="usage-bar-seg is-front"
                                  style={{
                                    height: `${ccpPct}%`,
                                    background: 'var(--primary)',
                                  }}
                                />
                              )}
                            </div>
                          </div>
                          <span className="usage-bar-xlabel mono">
                            {h.hour % 3 === 0 ? String(h.hour).padStart(2, '0') : ''}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  <div className="usage-legend">
                    <span><i style={{ background: 'var(--primary)' }} />CCP 활성</span>
                    <span><i style={{ background: 'color-mix(in srgb, var(--primary) 26%, var(--border))' }} />전체 활성</span>
                    <span style={{ marginLeft: 'auto', color: 'var(--muted)' }}>09~18시 음영</span>
                  </div>
                </div>
              </div>

              {/* Mid Breakdown Row: Mode Share + Top Features */}
              <div className="usage-mid-grid">
                <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                    <Layers size={15} style={{ color: 'var(--primary)' }} />
                    <span style={{ fontWeight: 700, fontSize: 13 }}>모드별 사용 비중</span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
                    {(data?.modeBreakdown || []).map((m) => (
                      <div key={m.mode} className="usage-hbar-row">
                        <div className="usage-hbar-top">
                          <span style={{ fontWeight: 600, fontSize: 12.5 }}>{m.label}</span>
                          <span className="mono" style={{ fontSize: 12, color: 'var(--muted)' }}>
                            <strong style={{ color: 'var(--text)' }}>{formatDurationKo(m.minutes)}</strong>
                            {' · '}
                            {m.sharePercent}% ({m.users}명)
                          </span>
                        </div>
                        <div className="usage-hbar-track">
                          <div
                            className="usage-hbar-fill"
                            style={{
                              width: `${Math.min(100, m.minutes > 0 ? Math.max(3, m.sharePercent) : 0)}%`,
                              background: modeBarColor(m.mode),
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                      <Activity size={15} style={{ color: 'var(--primary)' }} />
                      <span style={{ fontWeight: 700, fontSize: 13 }}>기능 · 메뉴 활용 TOP</span>
                    </div>
                    <span className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>
                      총 {kpi?.featureEventCount ?? 0}건
                    </span>
                  </div>
                  {topFeatures.length === 0 ? (
                    <div style={{ padding: '26px 8px', textAlign: 'center', color: 'var(--muted)', fontSize: 12 }}>
                      집계된 기능 이벤트가 없습니다.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {topFeatures.map((f) => {
                        const pct = Math.max(4, Math.round((f.count / maxFeatureCount) * 100));
                        return (
                          <div key={`${f.category}-${f.eventType}-${f.targetKey}`} className="usage-hbar-row">
                            <div className="usage-hbar-top">
                              <span style={{ fontSize: 12, fontWeight: 600 }}>{f.label}</span>
                              <span className="mono" style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                                <strong style={{ color: 'var(--text)' }}>{f.count}회</strong> · {f.uniqueUsers}명
                              </span>
                            </div>
                            <div className="usage-hbar-track">
                              <div
                                className="usage-hbar-fill"
                                style={{
                                  width: `${pct}%`,
                                  background: f.category === 'CCP' ? 'var(--primary)' : f.category === 'STREAM' ? 'var(--warn)' : '#6366f1',
                                }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* Detail Table with Progressive Disclosure Tabs (Centers default / Users secondary) */}
              <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                  <SegmentedTabs<DetailTab>
                    value={detailTab}
                    onChange={setDetailTab}
                    ariaLabel="상세 집계 보기"
                    items={[
                      { value: 'centers', label: `센터별 현황 (${data?.centerBreakdown?.length ?? 0})` },
                      { value: 'users', label: `계정별 상세 (${data?.userBreakdown?.length ?? 0})` },
                    ]}
                  />
                  {customerFilter && (
                    <button type="button" className="btn xs" onClick={() => setCustomerFilter('')}>
                      센터 필터 해제: {customerFilter} ×
                    </button>
                  )}
                </div>

                {detailTab === 'centers' ? (
                  <div style={{ overflow: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>센터명</th>
                          <th style={{ width: 90, textAlign: 'right' }}>활성 인원</th>
                          <th style={{ width: 90, textAlign: 'right' }}>활성 일수</th>
                          <th style={{ width: 135, textAlign: 'right' }}>CCP 가동시간</th>
                          <th style={{ width: 120, textAlign: 'right' }}>PiP · 위젯 비중</th>
                          <th style={{ width: 120, textAlign: 'right' }}>포탈 활동</th>
                          <th style={{ width: 90, textAlign: 'right' }}>로그인</th>
                          <th style={{ width: 100, textAlign: 'right' }}>기능 이벤트</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(data?.centerBreakdown || []).length === 0 ? (
                          <tr>
                            <td colSpan={8} style={{ textAlign: 'center', padding: 28, color: 'var(--muted)' }}>
                              조회 기간 내 센터별 활동 이력이 없습니다.
                            </td>
                          </tr>
                        ) : (
                          (data?.centerBreakdown || []).map((c) => {
                            const pipShare =
                              c.ccpMinutes > 0 ? Math.round((c.pipWidgetMinutes * 1000) / c.ccpMinutes) / 10 : 0;
                            const isClickable = c.customerName !== '전체 센터 / 미지정';
                            return (
                              <tr
                                key={c.customerName}
                                style={isClickable ? { cursor: 'pointer' } : undefined}
                                onClick={() => {
                                  if (isClickable) {
                                    setCustomerFilter((cur) => (cur === c.customerName ? '' : c.customerName));
                                  }
                                }}
                              >
                                <td style={{ fontWeight: 700 }}>
                                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                                    <Building2 size={13} style={{ color: 'var(--muted)' }} />
                                    {c.customerName}
                                  </span>
                                </td>
                                <td className="mono" style={{ textAlign: 'right' }}>{c.activeUsers}명</td>
                                <td className="mono" style={{ textAlign: 'right' }}>{c.activeDays}일</td>
                                <td className="mono" style={{ textAlign: 'right', fontWeight: 700 }}>
                                  {formatDurationKo(c.ccpMinutes)}
                                </td>
                                <td className="mono" style={{ textAlign: 'right' }}>
                                  {c.ccpMinutes > 0 ? `${pipShare}%` : '-'}
                                </td>
                                <td className="mono" style={{ textAlign: 'right', color: 'var(--muted)' }}>
                                  {formatDurationKo(c.portalMinutes)}
                                </td>
                                <td className="mono" style={{ textAlign: 'right' }}>{c.loginCount}회</td>
                                <td className="mono" style={{ textAlign: 'right' }}>{c.featureEvents}건</td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div style={{ overflow: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>사용자</th>
                          <th style={{ width: 80 }}>역할</th>
                          <th>담당 센터</th>
                          <th style={{ width: 82, textAlign: 'right' }}>활성 일수</th>
                          <th style={{ width: 120, textAlign: 'right' }}>CCP 총 시간</th>
                          <th style={{ width: 165, textAlign: 'right' }}>PiP / 위젯 / 웹</th>
                          <th style={{ width: 105, textAlign: 'right' }}>포탈 활동</th>
                          <th style={{ width: 78, textAlign: 'right' }}>로그인</th>
                          <th style={{ width: 130, textAlign: 'right' }}>최근 활동</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(data?.userBreakdown || []).length === 0 ? (
                          <tr>
                            <td colSpan={9} style={{ textAlign: 'center', padding: 28, color: 'var(--muted)' }}>
                              표시할 계정이 없습니다.
                            </td>
                          </tr>
                        ) : (
                          (data?.userBreakdown || []).map((u) => (
                            <tr key={u.username}>
                              <td>
                                <span style={{ fontWeight: 700 }}>{u.displayName}</span>{' '}
                                <span className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>
                                  ({u.username})
                                </span>
                              </td>
                              <td>
                                <span className={`pill ${roleBadgeClass(u.role)}`}>
                                  {roleLabelKo(u.role)}
                                </span>
                              </td>
                              <td style={{ fontSize: 12, color: 'var(--muted)' }}>
                                {u.assignedCenters.length > 0 ? u.assignedCenters.join(', ') : '전체'}
                              </td>
                              <td className="mono" style={{ textAlign: 'right' }}>{u.activeDays}일</td>
                              <td className="mono" style={{ textAlign: 'right', fontWeight: 700 }}>
                                {formatDurationKo(u.ccpMinutes)}
                              </td>
                              <td className="mono" style={{ textAlign: 'right', fontSize: 11.5, color: 'var(--muted)' }}>
                                {formatHoursCompact(u.pipMinutes)} / {formatHoursCompact(u.widgetMinutes)} / {formatHoursCompact(u.tabMinutes)}
                              </td>
                              <td className="mono" style={{ textAlign: 'right', color: 'var(--muted)' }}>
                                {formatDurationKo(u.portalMinutes)}
                              </td>
                              <td className="mono" style={{ textAlign: 'right' }}>{u.loginCount}회</td>
                              <td className="mono" style={{ textAlign: 'right', fontSize: 11, color: 'var(--muted)' }}>
                                {u.lastActiveAt || '-'}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      <ActiveSessionsModal
        open={sessionsModalOpen}
        onClose={() => setSessionsModalOpen(false)}
        onSessionsUpdated={setActiveSessions}
      />
    </div>
  );
};
