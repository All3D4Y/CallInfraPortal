import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  GitCompare,
  Grid,
  LayoutTemplate,
  PhoneCall,
  Pin,
  RefreshCw,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
import { api, subscribeCcpStream } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import { CcpCenterDetailDto, CcpSummaryResponse } from '../types/portal';
import { UserPreferences } from '../utils/userPrefs';

// Completely detachable lazy load: only requested when /api/health reports ccpVerifyEnabled=true
const LazyVerifyPanel = React.lazy(() => import('../features/ccp-verify/CcpVerifyPanel'));

interface Props {
  prefs: UserPreferences;
  onSavePrefs: (next: UserPreferences) => void;
}

function formatDuration(secInput: number): string {
  const s = Math.max(0, Math.floor(secInput));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
}

export const CcpPage: React.FC<Props> = ({ prefs, onSavePrefs }) => {
  const { user } = useAuth();
  const { notify } = useToast();

  const [editLayout, setEditLayout] = useState(false);
  const [summary, setSummary] = useState<CcpSummaryResponse | null>(null);
  const [selectedCenter, setSelectedCenter] = useState<string>(() => {
    if (user?.restrictToAssigned && user?.assignedCustomers?.length) {
      return user.assignedCustomers[0];
    }
    return prefs.ccpSelectedCustomer || user?.assignedCustomers?.[0] || '';
  });
  const [centerDetail, setCenterDetail] = useState<CcpCenterDetailDto | null>(null);
  const [streamConnected, setStreamConnected] = useState(false);
  const [streamError, setStreamError] = useState('');
  const [agentSearch, setAgentSearch] = useState('');
  const [agentStatusFilter, setAgentStatusFilter] = useState('ALL');
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));

  // Optional detachable verification module toggle
  const [verifyEnabled, setVerifyEnabled] = useState(false);
  const [showVerify, setShowVerify] = useState(false);

  // Floating Mini Widget live window ref
  const miniWinRef = useRef<Window | null>(null);

  const preset = prefs.ccpLayoutPreset;
  const widgets = prefs.ccpWidgets;
  const miniMetrics = prefs.ccpMiniMetrics;

  useEffect(() => {
    api
      .health()
      .then((h) => setVerifyEnabled(Boolean(h.ccpVerifyEnabled)))
      .catch(() => {});
  }, []);

  // 1-second tick for live count-up timers (waiting time & agent status durations)
  useEffect(() => {
    const id = window.setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Sync default assigned customer when user/prefs load
  useEffect(() => {
    if (summary?.restrictedToAssigned && summary.centers.length > 0) {
      if (!selectedCenter || !summary.centers.some((c) => c.customerName === selectedCenter)) {
        setSelectedCenter(summary.centers[0].customerName);
      }
    }
  }, [summary, selectedCenter]);

  // Subscribe to SSE stream (Tier 1 when selectedCenter === '', Tier 1 + Tier 2 when selectedCenter set)
  const reloadOnce = useCallback(async () => {
    try {
      const s = await api.getCcpSummary();
      setSummary(s);
      if (selectedCenter) {
        const d = await api.getCcpCenterDetail(selectedCenter);
        setCenterDetail(d);
      } else {
        setCenterDetail(null);
      }
    } catch (e: any) {
      notify(e.message, 'err');
    }
  }, [selectedCenter, notify]);

  useEffect(() => {
    const stop = subscribeCcpStream(
      selectedCenter,
      (ev) => {
        if (ev.summary) setSummary(ev.summary);
        if (selectedCenter && ev.centerDetail) {
          setCenterDetail(ev.centerDetail);
        } else if (!selectedCenter) {
          setCenterDetail(null);
        }
      },
      (active, err) => {
        setStreamConnected(active);
        setStreamError(err || '');
      }
    );
    return stop;
  }, [selectedCenter]);

  const handleSelectCenter = (cname: string) => {
    setSelectedCenter(cname);
    if (!cname) setCenterDetail(null);
    onSavePrefs({ ...prefs, ccpSelectedCustomer: cname });
  };

  const setPreset = (p: UserPreferences['ccpLayoutPreset']) => {
    onSavePrefs({ ...prefs, ccpLayoutPreset: p });
  };

  const toggleWidget = (key: keyof UserPreferences['ccpWidgets']) => {
    onSavePrefs({
      ...prefs,
      ccpWidgets: { ...widgets, [key]: !widgets[key] },
    });
  };

  const toggleMiniMetric = (key: keyof UserPreferences['ccpMiniMetrics']) => {
    onSavePrefs({
      ...prefs,
      ccpMiniMetrics: { ...miniMetrics, [key]: !miniMetrics[key] },
    });
  };

  const currentCenterSummary = useMemo(() => {
    if (centerDetail?.summary) return centerDetail.summary;
    if (selectedCenter && summary) {
      return summary.centers.find((c) => c.customerName === selectedCenter) || null;
    }
    return null;
  }, [centerDetail, selectedCenter, summary]);

  const warnWaitCount = prefs.ccpWarnWaiting || summary?.thresholds?.warnWaitingCalls || 3;
  const warnWaitSec = prefs.ccpWarnWaitSec || summary?.thresholds?.warnMaxWaitSeconds || 30;
  const warnSla = prefs.ccpWarnSla || summary?.thresholds?.warnSlaPercent || 85;

  const isAlertWaiting = (c: { waitingCalls: number }) => c.waitingCalls >= warnWaitCount;
  const getLiveMaxWait = useCallback(
    (c: { maxWaitTimeSec: number; maxWaitEstimatedAtMs: number; waitingCalls: number }) => {
      if (c.waitingCalls > 0 && c.maxWaitEstimatedAtMs > 0) {
        return Math.max(c.maxWaitTimeSec, Math.floor((nowSec * 1000 - c.maxWaitEstimatedAtMs) / 1000));
      }
      return c.maxWaitTimeSec;
    },
    [nowSec]
  );

  // Sync live metrics into open Floating Mini Widget (PiP / Popup) every second/SSE update
  useEffect(() => {
    const win = miniWinRef.current;
    if (!win || win.closed) return;
    const doc = win.document;

    const gt = summary?.globalTotals;
    const waiting = currentCenterSummary ? currentCenterSummary.waitingCalls : (gt?.totalWaitingCalls ?? 0);
    const maxWait = currentCenterSummary ? getLiveMaxWait(currentCenterSummary) : (gt?.maxWaitTimeSec ?? 0);
    const waitAgents = currentCenterSummary ? currentCenterSummary.waitAgents : (gt?.totalWaitAgents ?? 0);
    const onCallAgents = currentCenterSummary ? currentCenterSummary.onCallAgents : (gt?.totalOnCallAgents ?? 0);
    const answered = currentCenterSummary ? currentCenterSummary.answeredCalls : (gt?.totalAnsweredCalls ?? 0);
    const sla = currentCenterSummary ? currentCenterSummary.slaPercent : (gt?.avgSlaPercent ?? 0);

    const setEl = (id: string, val: string, color?: string) => {
      const el = doc.getElementById(id);
      if (el) {
        el.textContent = val;
        if (color) el.style.color = color;
      }
    };

    setEl('m-center', selectedCenter || '전체 센터');
    setEl('m-status', streamConnected ? 'LIVE' : '재연결', streamConnected ? '#6EE7B7' : '#FCD34D');
    setEl('m-waiting', String(waiting), waiting >= warnWaitCount ? '#F87171' : '#6EE7B7');
    setEl('m-maxwait', formatDuration(maxWait), maxWait >= warnWaitSec ? '#F87171' : '#E6EDF3');
    setEl('m-waitagents', `${waitAgents}명`);
    setEl('m-oncall', `${onCallAgents}명`);
    setEl('m-answered', String(answered));
    setEl('m-sla', `${sla}%`, sla < warnSla && answered > 0 ? '#F87171' : '#FCD34D');
    setEl('m-time', new Date(nowSec * 1000).toLocaleTimeString('ko-KR'));
  }, [summary, currentCenterSummary, selectedCenter, streamConnected, nowSec, getLiveMaxWait, warnWaitCount, warnWaitSec, warnSla]);

  useEffect(() => {
    return () => {
      if (miniWinRef.current && !miniWinRef.current.closed) {
        try { miniWinRef.current.close(); } catch {}
      }
    };
  }, []);

  const openFloatingMiniWidget = async () => {
    const htmlBody = `
      <div style="font-family:'Malgun Gothic',sans-serif;background:#0F1117;color:#E6EDF3;padding:10px 12px;height:100vh;box-sizing:border-box;display:flex;flex-direction:column;gap:8px;user-select:none;">
        <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #2D3343;padding-bottom:6px;">
          <div style="display:flex;align-items:center;gap:6px;min-width:0;">
            <strong style="font-size:12.5px;color:#3B82F6;">CCP 미니</strong>
            <span id="m-center" style="font-size:11.5px;font-weight:700;color:#E6EDF3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${selectedCenter || '전체 센터'}</span>
          </div>
          <span id="m-status" style="font-size:10px;background:#1E293B;color:#6EE7B7;padding:2px 6px;border-radius:99px;font-weight:700;">LIVE</span>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;flex:1;">
          ${miniMetrics.waiting ? '<div style="background:#171A23;border:1px solid #2D3343;border-radius:6px;padding:7px 9px;"><div style="font-size:10px;color:#94A3B8;">대기호</div><div id="m-waiting" style="font-size:19px;font-weight:800;color:#6EE7B7;">--</div></div>' : ''}
          ${miniMetrics.maxWait ? '<div style="background:#171A23;border:1px solid #2D3343;border-radius:6px;padding:7px 9px;"><div style="font-size:10px;color:#94A3B8;">최장대기</div><div id="m-maxwait" style="font-size:19px;font-weight:800;font-family:monospace;">--:--</div></div>' : ''}
          ${miniMetrics.waitAgents ? '<div style="background:#171A23;border:1px solid #2D3343;border-radius:6px;padding:7px 9px;"><div style="font-size:10px;color:#94A3B8;">대기 상담원</div><div id="m-waitagents" style="font-size:17px;font-weight:800;color:#93C5FD;">--</div></div>' : ''}
          ${miniMetrics.onCallAgents ? '<div style="background:#171A23;border:1px solid #2D3343;border-radius:6px;padding:7px 9px;"><div style="font-size:10px;color:#94A3B8;">통화 중</div><div id="m-oncall" style="font-size:17px;font-weight:800;color:#E6EDF3;">--</div></div>' : ''}
          ${miniMetrics.answered ? '<div style="background:#171A23;border:1px solid #2D3343;border-radius:6px;padding:7px 9px;"><div style="font-size:10px;color:#94A3B8;">금일 응대</div><div id="m-answered" style="font-size:17px;font-weight:800;">--</div></div>' : ''}
          ${miniMetrics.sla ? '<div style="background:#171A23;border:1px solid #2D3343;border-radius:6px;padding:7px 9px;"><div style="font-size:10px;color:#94A3B8;">SLA (%)</div><div id="m-sla" style="font-size:17px;font-weight:800;color:#FCD34D;">--%</div></div>' : ''}
        </div>
        <div style="display:flex;justify-content:space-between;font-size:10.5px;color:#64748B;">
          <span>Call Infra Portal 실시간 연동</span>
          <span id="m-time">--:--:--</span>
        </div>
      </div>
    `;

    if (miniWinRef.current && !miniWinRef.current.closed) {
      try { miniWinRef.current.close(); } catch {}
    }

    const dpip = (window as any).documentPictureInPicture;
    if (dpip && typeof dpip.requestWindow === 'function') {
      try {
        const pipWin: Window = await dpip.requestWindow({ width: 350, height: 290 });
        pipWin.document.body.style.margin = '0';
        pipWin.document.body.innerHTML = htmlBody;
        miniWinRef.current = pipWin;
        pipWin.addEventListener('pagehide', () => {
          if (miniWinRef.current === pipWin) miniWinRef.current = null;
        });
        notify('실시간 항상 위(Always-on-Top) 미니 위젯 창이 열렸습니다.', 'ok');
        return;
      } catch {
        // Fallback below
      }
    }

    const pop = window.open('', 'call_infra_ccp_widget', 'popup=yes,width=360,height=300,resizable=yes');
    if (pop) {
      pop.document.title = `CCP 미니 - ${selectedCenter || '전체'}`;
      pop.document.body.style.margin = '0';
      pop.document.body.innerHTML = htmlBody;
      miniWinRef.current = pop;
      pop.addEventListener('beforeunload', () => {
        if (miniWinRef.current === pop) miniWinRef.current = null;
      });
      notify('실시간 팝업 미니 위젯 창이 열렸습니다.', 'info');
    } else {
      notify('브라우저 팝업 차단을 해제한 후 다시 시도하세요.', 'warn');
    }
  };

  const filteredAgents = useMemo(() => {
    const list = centerDetail?.agents || [];
    const q = agentSearch.trim().toLowerCase();
    return list.filter((a) => {
      if (agentStatusFilter === 'ACTIVE' && a.statusName === 'LoggedOut') return false;
      if (agentStatusFilter === 'WAIT' && a.statusName !== 'WaitForNextCall') return false;
      if (agentStatusFilter === 'CALL' && !a.statusName.startsWith('Call')) return false;
      if (agentStatusFilter === 'ACW' && !a.statusName.startsWith('AfterCallWork')) return false;
      if (agentStatusFilter === 'NR' && a.statusName !== 'NotReadyForNextCall') return false;
      if (!q) return true;
      return (
        a.employeeId.toLowerCase().includes(q) ||
        a.name.toLowerCase().includes(q) ||
        a.loginId.toLowerCase().includes(q) ||
        a.reasonLabelKo.toLowerCase().includes(q)
      );
    });
  }, [centerDetail, agentSearch, agentStatusFilter]);

  const gridTemplateColumns =
    preset === 'stack-1' ? '1fr' : preset === 'dense-3' ? 'repeat(3, 1fr)' : 'repeat(2, 1fr)';

  const cs = currentCenterSummary;
  const gt = summary?.globalTotals;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      <div className="sub-header">
        <div className="block-title-group">
          <span className="block-accent oxe" />
          <span className="block-title">실시간 CCP 모니터링</span>
          <span className={`pill ${summary?.statServerConnected && streamConnected ? 'ok' : 'warn'}`}>
            <span className="dot" />
            {summary?.statServerConnected
              ? (streamConnected ? `실시간 (${summary.activeEndpoint || 'StatServer'})` : streamError || '스트림 연결중')
              : 'StatServer 오프라인'}
          </span>

          <select
            className="select sm"
            style={{ width: 210 }}
            value={selectedCenter}
            onChange={(e) => handleSelectCenter(e.target.value)}
            disabled={Boolean(summary?.restrictedToAssigned && (summary?.centers.length || 0) <= 1)}
          >
            {!summary?.restrictedToAssigned && (
              <option value="">전체 센터 종합 ({summary?.centers.length || 0}개)</option>
            )}
            {(summary?.centers || []).map((c) => (
              <option key={c.customerName} value={c.customerName}>
                {c.customerName} ({c.loggedInAgents}명 로그인 · 대기 {c.waitingCalls}콜)
              </option>
            ))}
          </select>
        </div>

        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
          <button className="btn sm" onClick={reloadOnce} title="수동 새로고침">
            <RefreshCw size={12} /> 새로고침
          </button>
          {verifyEnabled && (
            <button
              className={`btn sm ${showVerify ? 'primary' : ''}`}
              onClick={() => setShowVerify((v) => !v)}
            >
              <GitCompare size={12} /> CCPulse+ 비교 검증
            </button>
          )}
          <button
            className={`btn sm ${editLayout ? 'primary' : ''}`}
            onClick={() => setEditLayout((v) => !v)}
          >
            <SlidersHorizontal size={12} /> {editLayout ? '레이아웃 완료' : '위젯 레이아웃 조절'}
          </button>
          <button className="btn sm oxe" onClick={openFloatingMiniWidget}>
            <Pin size={12} /> 항상 위 미니 위젯 띄우기
          </button>
        </div>
      </div>

      <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: 12, display: 'flex', flexDirection: 'column', gap: 12 }}>
        {/* Detachable Verify Panel (lazy-loaded only if backend enables ccp.verify.enabled) */}
        {verifyEnabled && showVerify && (
          <Suspense fallback={<div className="card">검증 모듈 로딩 중...</div>}>
            <LazyVerifyPanel customerName={selectedCenter} onClose={() => setShowVerify(false)} />
          </Suspense>
        )}

        {/* Layout & Personal Threshold Customization Panel */}
        {editLayout && (
          <div className="card" style={{ borderColor: 'var(--oxe)', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontWeight: 700, fontSize: 12 }}>위젯 배치:</span>
                <div className="segmented">
                  <button className={`segmented-btn ${preset === 'grid-2x2' ? 'active' : ''}`} onClick={() => setPreset('grid-2x2')}>
                    <Grid size={11} /> 2×2 표준
                  </button>
                  <button className={`segmented-btn ${preset === 'dense-3' ? 'active' : ''}`} onClick={() => setPreset('dense-3')}>
                    <LayoutTemplate size={11} /> 3열 밀집
                  </button>
                  <button className={`segmented-btn ${preset === 'stack-1' ? 'active' : ''}`} onClick={() => setPreset('stack-1')}>
                    1열 세로(구석 배치용)
                  </button>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 12 }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
                  <input type="checkbox" checked={widgets.queues} onChange={() => toggleWidget('queues')} /> 큐 현황
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
                  <input type="checkbox" checked={widgets.agents} onChange={() => toggleWidget('agents')} /> 상담원 상태
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
                  <input type="checkbox" checked={widgets.calls} onChange={() => toggleWidget('calls')} /> 응대 · 포기콜
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
                  <input type="checkbox" checked={widgets.sla} onChange={() => toggleWidget('sla')} /> SLA · 경보
                </label>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, paddingTop: 8, borderTop: '1px dashed var(--border)', fontSize: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontWeight: 700 }}>미니창 표시 지표:</span>
                {(
                  [
                    ['waiting', '대기호'],
                    ['maxWait', '최장대기'],
                    ['waitAgents', '대기인원'],
                    ['onCallAgents', '통화인원'],
                    ['answered', '금일응대'],
                    ['sla', 'SLA'],
                  ] as [keyof UserPreferences['ccpMiniMetrics'], string][]
                ).map(([k, lbl]) => (
                  <label key={k} style={{ display: 'inline-flex', alignItems: 'center', gap: 3, cursor: 'pointer' }}>
                    <input type="checkbox" checked={miniMetrics[k]} onChange={() => toggleMiniMetric(k)} /> {lbl}
                  </label>
                ))}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontWeight: 700 }}>개인 경보 임계치:</span>
                <label>대기&gt;=</label>
                <input
                  className="input sm mono"
                  style={{ width: 52 }}
                  value={prefs.ccpWarnWaiting}
                  onChange={(e) => onSavePrefs({ ...prefs, ccpWarnWaiting: Number(e.target.value) || 0 })}
                />
                <label>최장(s)&gt;=</label>
                <input
                  className="input sm mono"
                  style={{ width: 56 }}
                  value={prefs.ccpWarnWaitSec}
                  onChange={(e) => onSavePrefs({ ...prefs, ccpWarnWaitSec: Number(e.target.value) || 0 })}
                />
                <label>SLA(%)&lt;</label>
                <input
                  className="input sm mono"
                  style={{ width: 54 }}
                  value={prefs.ccpWarnSla}
                  onChange={(e) => onSavePrefs({ ...prefs, ccpWarnSla: Number(e.target.value) || 0 })}
                />
              </div>
            </div>
          </div>
        )}

        {/* Top Real-Time KPI Summary Strip */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, minmax(120px, 1fr))', gap: 8 }}>
          <div className="kpi-card">
            <span className="kpi-label">현재 대기호</span>
            <span
              className="kpi-value mono"
              style={{
                color: (cs ? cs.waitingCalls : (gt?.totalWaitingCalls ?? 0)) >= warnWaitCount ? 'var(--err-fg)' : 'var(--oxe)',
              }}
            >
              {cs ? cs.waitingCalls : (gt?.totalWaitingCalls ?? 0)}
            </span>
          </div>
          <div className="kpi-card">
            <span className="kpi-label">최장 대기시간</span>
            <span className="kpi-value mono">
              {formatDuration(cs ? getLiveMaxWait(cs) : (gt?.maxWaitTimeSec ?? 0))}
            </span>
          </div>
          <div className="kpi-card">
            <span className="kpi-label">로그인 / 대기</span>
            <span className="kpi-value mono">
              {cs ? cs.loggedInAgents : (gt?.totalLoggedInAgents ?? 0)} / {cs ? cs.waitAgents : (gt?.totalWaitAgents ?? 0)}
            </span>
          </div>
          <div className="kpi-card">
            <span className="kpi-label">통화 / 후처리 / 이석</span>
            <span className="kpi-value mono" style={{ fontSize: 17 }}>
              {cs ? `${cs.onCallAgents} / ${cs.acwAgents} / ${cs.notReadyAgents}` : `${gt?.totalOnCallAgents ?? 0} / ${gt?.totalAcwAgents ?? 0} / ${gt?.totalNotReadyAgents ?? 0}`}
            </span>
          </div>
          <div className="kpi-card">
            <span className="kpi-label">금일 인입 / 응답 / 포기</span>
            <span className="kpi-value mono" style={{ fontSize: 16 }}>
              {cs ? `${cs.enteredCalls} / ${cs.answeredCalls} / ${cs.abandonedCalls}` : `${gt?.totalEnteredCalls ?? 0} / ${gt?.totalAnsweredCalls ?? 0} / ${gt?.totalAbandonedCalls ?? 0}`}
            </span>
          </div>
          <div className="kpi-card">
            <span className="kpi-label">서비스 레벨 (SLA)</span>
            <span className="kpi-value mono">
              {cs ? cs.slaPercent : (gt?.avgSlaPercent ?? 0)}%
            </span>
          </div>
        </div>

        {/* ALL CENTERS TIER 1 OVERVIEW TABLE */}
        {!selectedCenter ? (
          <div className="card" style={{ flex: 1, minHeight: 300, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div className="block-header" style={{ marginBottom: 0 }}>
              <div className="block-title-group">
                <Activity size={15} style={{ color: 'var(--oxe)' }} />
                <span className="block-title">전 고객사 실시간 현황 (클릭 시 상담사 Tier 2 상세 진입)</span>
              </div>
              <span className="muted" style={{ fontSize: 11.5 }}>Tier 1 상시 구독 · 750ms 실시간 반영</span>
            </div>
            <div className="table-wrap" style={{ flex: 1 }}>
              <table className="data-table centered">
                <thead>
                  <tr>
                    <th>센터명</th>
                    <th>대표 그룹</th>
                    <th>로그인</th>
                    <th>대기(상담사)</th>
                    <th>통화</th>
                    <th>후처리</th>
                    <th>총이석 (휴식/식사/교육/회의/프리뷰)</th>
                    <th>대기호</th>
                    <th>최장대기</th>
                    <th>인입</th>
                    <th>응답</th>
                    <th>포기</th>
                    <th>응답률</th>
                    <th>SLA</th>
                  </tr>
                </thead>
                <tbody>
                  {(summary?.centers || []).map((c) => {
                    const liveMax = getLiveMaxWait(c);
                    const alertW = isAlertWaiting(c);
                    const alertT = c.waitingCalls > 0 && liveMax >= warnWaitSec;
                    const alertS = c.enteredCalls > 0 && c.slaPercent < warnSla;
                    const reasonStr = ['휴식', '식사', '교육', '회의', '프리뷰']
                      .map((k) => c.reasonCounts?.[k] ?? 0)
                      .join('/');
                    return (
                      <tr
                        key={c.customerName}
                        style={{ cursor: 'pointer' }}
                        onClick={() => handleSelectCenter(c.customerName)}
                      >
                        <td style={{ fontWeight: 700, textAlign: 'left' }}>
                          {(alertW || alertT || alertS) && <AlertTriangle size={12} style={{ color: 'var(--err-fg)', marginRight: 4, verticalAlign: 'middle' }} />}
                          {c.customerName}
                        </td>
                        <td className="mono" style={{ fontSize: 11.5 }}>{c.primaryAgentGroup || '-'}</td>
                        <td className="mono" style={{ fontWeight: 700 }}>{c.loggedInAgents}</td>
                        <td className="mono" style={{ color: 'var(--primary)', fontWeight: 700 }}>{c.waitAgents}</td>
                        <td className="mono">{c.onCallAgents}</td>
                        <td className="mono">{c.acwAgents}</td>
                        <td className="mono">{c.notReadyAgents} <span className="muted">({reasonStr})</span></td>
                        <td className="mono" style={{ fontWeight: 800, color: alertW ? 'var(--err-fg)' : undefined }}>{c.waitingCalls}</td>
                        <td className="mono" style={{ color: alertT ? 'var(--err-fg)' : undefined }}>{formatDuration(liveMax)}</td>
                        <td className="mono">{c.enteredCalls}</td>
                        <td className="mono">{c.answeredCalls}</td>
                        <td className="mono">{c.abandonedCalls}</td>
                        <td className="mono">{c.answerRatePercent}%</td>
                        <td className="mono" style={{ color: alertS ? 'var(--err-fg)' : undefined }}>{c.slaPercent}%</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          /* SELECTED CENTER DETAIL VIEW (4 CONFIGURABLE WIDGETS + TIER 2 AGENTS) */
          <div style={{ display: 'grid', gridTemplateColumns, gap: 12 }}>
            {widgets.queues && (
              <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8, minHeight: 240 }}>
                <div className="block-header" style={{ marginBottom: 0 }}>
                  <div className="block-title-group">
                    <PhoneCall size={15} style={{ color: 'var(--primary)' }} />
                    <span className="block-title">큐 / RSI / VQueue 실시간 대기 현황</span>
                  </div>
                  <span className="chip">{centerDetail?.queues.length || 0}개 오브젝트</span>
                </div>
                <div className="table-wrap" style={{ maxHeight: 260 }}>
                  <table className="data-table centered">
                    <thead>
                      <tr>
                        <th>구분</th>
                        <th>오브젝트 (설명)</th>
                        <th>대기호</th>
                        <th>최장대기</th>
                        <th>인입</th>
                        <th>응답</th>
                        <th>포기</th>
                        <th>SLA</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(centerDetail?.queues || []).length === 0 ? (
                        <tr><td colSpan={8} style={{ color: 'var(--muted)', padding: 20 }}>매핑된 RoutePoint / VQueue 없음 (관리자 설정에서 지정 가능)</td></tr>
                      ) : (
                        (centerDetail?.queues || []).map((q) => (
                          <tr key={`${q.objectType}:${q.objectId}`}>
                            <td><span className="chip">{q.objectType}</span></td>
                            <td className="mono" style={{ textAlign: 'left', fontSize: 11.5 }}>{q.label || q.objectId}</td>
                            <td className="mono" style={{ fontWeight: 700, color: q.waitingCalls >= warnWaitCount ? 'var(--err-fg)' : undefined }}>{q.waitingCalls}</td>
                            <td className="mono">{formatDuration(q.maxWaitTimeSec)}</td>
                            <td className="mono">{q.enteredCalls}</td>
                            <td className="mono">{q.answeredCalls}</td>
                            <td className="mono">{q.abandonedCalls}</td>
                            <td className="mono">{q.serviceFactorPercent}%</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {widgets.agents && (
              <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8, minHeight: 240 }}>
                <div className="block-header" style={{ marginBottom: 0 }}>
                  <div className="block-title-group">
                    <Users size={15} style={{ color: 'var(--oxe)' }} />
                    <span className="block-title">상담원 실시간 상태 (Tier 2)</span>
                    <span className={`pill ${centerDetail?.tier2Active ? 'ok' : 'warn'}`}>
                      {centerDetail?.tier2Active ? `활성 · 뷰어 ${centerDetail.viewerCount}` : '초기화중'}
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <select className="select sm" style={{ width: 92 }} value={agentStatusFilter} onChange={(e) => setAgentStatusFilter(e.target.value)}>
                      <option value="ACTIVE">로그인만</option>
                      <option value="ALL">전체 ({centerDetail?.agents.length || 0})</option>
                      <option value="WAIT">대기</option>
                      <option value="CALL">통화</option>
                      <option value="ACW">후처리</option>
                      <option value="NR">이석</option>
                    </select>
                    <input
                      className="input sm"
                      style={{ width: 130 }}
                      value={agentSearch}
                      onChange={(e) => setAgentSearch(e.target.value)}
                      placeholder="사번/이름/사유..."
                    />
                  </div>
                </div>

                {cs && (
                  <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', fontSize: 11 }}>
                    <span className="chip">로그인 {cs.loggedInAgents}</span>
                    <span className="pill ok">대기 {cs.waitAgents}</span>
                    <span className="pill warn">통화 {cs.onCallAgents}</span>
                    <span className="pill">후처리 {cs.acwAgents}</span>
                    <span className="pill err">이석 {cs.notReadyAgents}</span>
                    {Object.entries(cs.reasonCounts || {}).map(([rk, rv]) => (
                      <span key={rk} className="chip">{rk}: {rv}</span>
                    ))}
                  </div>
                )}

                <div className="table-wrap" style={{ maxHeight: 240 }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>사번</th>
                        <th>이름</th>
                        <th>Login</th>
                        <th>Place/DN</th>
                        <th>상태 / 이석사유</th>
                        <th>지속시간</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredAgents.length === 0 ? (
                        <tr><td colSpan={6} style={{ textAlign: 'center', color: 'var(--muted)', padding: 18 }}>표시할 상담원 없음</td></tr>
                      ) : (
                        filteredAgents.map((a) => {
                          const dur = a.stateChangedAtEpoch > 0 ? Math.max(0, nowSec - a.stateChangedAtEpoch) : 0;
                          const pillCls =
                            a.statusName === 'WaitForNextCall' ? 'ok'
                            : a.statusName.startsWith('Call') ? 'warn'
                            : a.statusName === 'NotReadyForNextCall' ? 'err'
                            : '';
                          return (
                            <tr key={a.employeeId}>
                              <td className="mono">{a.employeeId}</td>
                              <td style={{ fontWeight: 700 }}>{a.name}</td>
                              <td className="mono">{a.loginId || '-'}</td>
                              <td className="mono" style={{ fontSize: 11 }}>{a.placeId || a.dnId || '-'}</td>
                              <td>
                                <span className={`pill ${pillCls}`}>
                                  {a.statusLabelKo}{a.reasonLabelKo ? ` (${a.reasonLabelKo})` : ''}
                                </span>
                              </td>
                              <td className="mono" style={{ fontWeight: 700 }}>
                                {a.stateChangedAtEpoch > 0 ? formatDuration(dur) : '-'}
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

            {widgets.calls && cs && (
              <div className="card" style={{ minHeight: 190 }}>
                <div className="block-header">
                  <div className="block-title-group">
                    <Activity size={15} />
                    <span className="block-title">금일 인입 · 응대율 · 포기콜 · 처리시간</span>
                  </div>
                  <span className="chip">{cs.primaryAgentGroup || cs.customerName}</span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8, fontSize: 12 }}>
                  <div className="kpi-card"><span className="kpi-label">금일 인입 (Entered)</span><span className="kpi-value mono">{cs.enteredCalls}</span></div>
                  <div className="kpi-card"><span className="kpi-label">응답 (Answered)</span><span className="kpi-value mono">{cs.answeredCalls} ({cs.answerRatePercent}%)</span></div>
                  <div className="kpi-card"><span className="kpi-label">포기 (Abandoned)</span><span className="kpi-value mono">{cs.abandonedCalls} ({cs.abandonRatePercent}%)</span></div>
                  <div className="kpi-card"><span className="kpi-label">평균처리시간(AHT)</span><span className="kpi-value mono">{formatDuration(cs.ahtSeconds)}</span></div>
                </div>
                <div style={{ marginTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap', fontSize: 11.5, color: 'var(--muted)' }}>
                  <span>그룹 IB 수: <strong className="mono">{cs.inboundCalls}</strong></span>
                  <span>· 그룹 OB 수: <strong className="mono">{cs.outboundCalls}</strong></span>
                  <span>· 통화시간: <strong className="mono">{formatDuration(cs.inboundTalkTimeSec)}</strong></span>
                  <span>· 후처리시간: <strong className="mono">{formatDuration(cs.workTimeSec)}</strong></span>
                  <span>· 총로그인: <strong className="mono">{formatDuration(cs.loginTimeSec)}</strong></span>
                </div>
              </div>
            )}

            {widgets.sla && cs && (
              <div className="card" style={{ minHeight: 190 }}>
                <div className="block-header">
                  <div className="block-title-group">
                    <AlertTriangle size={15} style={{ color: 'var(--warn-fg)' }} />
                    <span className="block-title">서비스 레벨(SLA) &amp; 실시간 임계치 경보</span>
                  </div>
                  <span className="chip">목표 {warnSla}%</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 12 }}>
                  <div className="mono" style={{ fontSize: 28, fontWeight: 800, color: cs.enteredCalls > 0 && cs.slaPercent < warnSla ? 'var(--err-fg)' : 'var(--oxe)' }}>
                    {cs.slaPercent}%
                  </div>
                  <div style={{ flex: 1, height: 12, borderRadius: 99, background: 'var(--surface-alt)', overflow: 'hidden', border: '1px solid var(--border)' }}>
                    <div
                      style={{
                        width: `${Math.min(100, Math.max(0, cs.slaPercent))}%`,
                        height: '100%',
                        background: cs.enteredCalls > 0 && cs.slaPercent < warnSla ? 'var(--err-fg)' : 'var(--oxe)',
                        transition: 'width 0.3s ease',
                      }}
                    />
                  </div>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>대기호 임계치 ({warnWaitCount}콜 이상)</span>
                    <span className={`pill ${cs.waitingCalls >= warnWaitCount ? 'err' : 'ok'}`}>
                      {cs.waitingCalls >= warnWaitCount ? `경고 (${cs.waitingCalls}콜)` : `정상 (${cs.waitingCalls}콜)`}
                    </span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>최장 대기시간 ({warnWaitSec}초 이상)</span>
                    <span className={`pill ${getLiveMaxWait(cs) >= warnWaitSec && cs.waitingCalls > 0 ? 'err' : 'ok'}`}>
                      {getLiveMaxWait(cs) >= warnWaitSec && cs.waitingCalls > 0 ? `경고 (${getLiveMaxWait(cs)}초)` : `정상 (${getLiveMaxWait(cs)}초)`}
                    </span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>목표 SLA ({warnSla}% 미만)</span>
                    <span className={`pill ${cs.enteredCalls > 0 && cs.slaPercent < warnSla ? 'err' : 'ok'}`}>
                      {cs.enteredCalls > 0 && cs.slaPercent < warnSla ? `미달 (${cs.slaPercent}%)` : `정상 (${cs.slaPercent}%)`}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
