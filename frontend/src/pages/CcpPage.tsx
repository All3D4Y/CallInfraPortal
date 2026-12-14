import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowRight, BarChart3, GitCompare, Pin, RefreshCw, Sparkles } from 'lucide-react';
import { api, subscribeCcpStream } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import { CcpBlockId, CcpCenterDetailDto, CcpSummaryResponse } from '../types/portal';
import { createPortalFixedWorkspace } from '../utils/ccpGridLayout';
import { UserPreferences } from '../utils/userPrefs';
import { CcpWidgetCanvas } from '../components/ccp/CcpWidgetCanvas';
import { CcpDetachedWidgetView } from '../components/ccp/CcpDetachedWidgetView';
import { CcpChartsPanel, CcpTrendPoint } from '../components/ccp/CcpChartsPanel';
import { CcpBlockExpandModal, ExpandableCcpBlockId } from '../components/modals/CcpBlockExpandModal';
import { attachDraggableModalHandlers } from '../utils/modalDrag';
import { trackUsageEvent, useUsageHeartbeat } from '../utils/usageTracker';

// Completely detachable lazy load: only requested when /api/health reports ccpVerifyEnabled=true
const LazyVerifyPanel = React.lazy(() => import('../features/ccp-verify/CcpVerifyPanel'));

interface Props {
  prefs: UserPreferences;
  onSavePrefs: (next: UserPreferences) => void;
  entryNonce?: number;
  isVisible?: boolean;
}

interface PipTarget {
  win: Window;
  host: HTMLElement;
}

function copyStylesAndTheme(srcDoc: Document, dstDoc: Document) {
  dstDoc.head.innerHTML = '';
  srcDoc.querySelectorAll('link[rel="stylesheet"], style').forEach((node) => {
    if (node.tagName === 'LINK') {
      const link = dstDoc.createElement('link');
      link.rel = 'stylesheet';
      link.href = (node as HTMLLinkElement).href;
      dstDoc.head.appendChild(link);
    } else {
      const style = dstDoc.createElement('style');
      style.textContent = node.textContent;
      dstDoc.head.appendChild(style);
    }
  });
  const theme = srcDoc.documentElement.getAttribute('data-theme');
  if (theme) {
    dstDoc.documentElement.setAttribute('data-theme', theme);
  }
  dstDoc.body.style.margin = '0';
  dstDoc.body.style.padding = '0';
  dstDoc.body.style.height = '100vh';
  dstDoc.body.style.overflow = 'hidden';
}

const MonitorSidebarIcon: React.FC = () => (
  <svg
    width="38"
    height="38"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <rect x="2.9" y="3.9" width="5.6" height="12.2" rx="1.1" fill="currentColor" opacity="0.18" stroke="none" />
    <rect x="2" y="3" width="20" height="14" rx="2.2" />
    <line x1="8.6" y1="3.2" x2="8.6" y2="16.8" />
    <line x1="4.5" y1="6.8" x2="6.6" y2="6.8" />
    <line x1="4.5" y1="9.8" x2="6.6" y2="9.8" />
    <line x1="4.5" y1="12.8" x2="6.6" y2="12.8" />
    <rect x="11.2" y="6.3" width="8.2" height="3.3" rx="0.8" fill="currentColor" opacity="0.1" />
    <line x1="11.2" y1="12.6" x2="15.4" y2="12.6" />
    <line x1="17.2" y1="12.6" x2="19.4" y2="12.6" />
    <line x1="12" y1="17" x2="12" y2="21" />
    <line x1="8" y1="21" x2="16" y2="21" />
  </svg>
);

export const CcpPage: React.FC<Props> = ({ prefs, onSavePrefs, entryNonce = 0, isVisible = true }) => {
  const { user, setCcpExemptSource } = useAuth();
  const { notify } = useToast();

  const isCenterRestricted = Boolean(user?.centerScoped || user?.restrictToAssigned);
  const [viewMode, setViewMode] = useState<'landing' | 'detail'>('landing');
  const [summary, setSummary] = useState<CcpSummaryResponse | null>(null);
  const [selectedCenter, setSelectedCenter] = useState<string>(() => {
    if (user?.centerScoped || user?.restrictToAssigned) {
      return user?.assignedCustomers?.[0] || '';
    }
    return '';
  });
  const [centerDetail, setCenterDetail] = useState<CcpCenterDetailDto | null>(null);
  const [streamConnected, setStreamConnected] = useState(false);
  const [streamError, setStreamError] = useState('');
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));

  // Optional detachable verification module toggle
  const [verifyEnabled, setVerifyEnabled] = useState(false);
  const [showVerify, setShowVerify] = useState(false);
  const [trendPoints, setTrendPoints] = useState<CcpTrendPoint[]>([]);
  const [expandedBlock, setExpandedBlock] = useState<ExpandableCcpBlockId | null>(null);

  // Always-on-Top Document Picture-in-Picture React Portal state
  const [pipTarget, setPipTarget] = useState<PipTarget | null>(null);
  const pipTargetRef = useRef<PipTarget | null>(null);
  pipTargetRef.current = pipTarget;
  const isRestrictedRef = useRef(isCenterRestricted);
  isRestrictedRef.current = isCenterRestricted;
  const assignedCustomersRef = useRef(user?.assignedCustomers);
  assignedCustomersRef.current = user?.assignedCustomers;

  useEffect(() => {
    if (!pipTarget || pipTarget.win.closed) return;
    return attachDraggableModalHandlers(pipTarget.win);
  }, [pipTarget]);

  useEffect(() => {
    if (!expandedBlock) return;
    if (!selectedCenter && expandedBlock !== 'centers') {
      setExpandedBlock(null);
    } else if (selectedCenter && expandedBlock === 'centers') {
      setExpandedBlock(null);
    }
  }, [selectedCenter, expandedBlock]);

  const portalWorkspace = useMemo(() => createPortalFixedWorkspace(), []);

  useEffect(() => {
    setViewMode('landing');
    setShowVerify(false);
    setExpandedBlock(null);
    const activePip = pipTargetRef.current;
    if (!activePip || activePip.win.closed) {
      setSelectedCenter(
        isRestrictedRef.current ? assignedCustomersRef.current?.[0] || '' : ''
      );
    }
  }, [entryNonce]);

  const appendTrendSample = useCallback(
    (s: CcpSummaryResponse | null, d: CcpCenterDetailDto | null, center: string) => {
      if (!s) return;
      const cs = center ? d?.summary || s.centers?.find((c) => c.customerName === center) : null;
      const waiting = cs ? cs.waitingCalls : s.globalTotals?.totalWaitingCalls ?? 0;
      const onCall = cs ? cs.onCallAgents : s.globalTotals?.totalOnCallAgents ?? 0;
      const slaRaw = cs ? cs.slaPercent : s.globalTotals?.avgSlaPercent ?? 0;
      const pt: CcpTrendPoint = {
        tsLabel: new Date().toTimeString().slice(0, 8),
        waiting,
        onCall,
        sla: Math.round(slaRaw * 10) / 10,
      };
      setTrendPoints((prev) => {
        const next = [...prev, pt];
        return next.length > 36 ? next.slice(next.length - 36) : next;
      });
    },
    []
  );

  useEffect(() => {
    api
      .health()
      .then((h) => setVerifyEnabled(Boolean(h.ccpVerifyEnabled)))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!summary) return;
    if (summary.restrictedToAssigned) {
      if (summary.centers.length > 0) {
        if (!selectedCenter || !summary.centers.some((c) => c.customerName === selectedCenter)) {
          setSelectedCenter(summary.centers[0].customerName);
        }
      } else if (selectedCenter) {
        setSelectedCenter('');
      }
    }
  }, [summary, selectedCenter]);

  const pipOpen = Boolean(pipTarget && !pipTarget.win.closed);
  const streamActive = Boolean(viewMode === 'detail' || pipOpen);

  useEffect(() => {
    setCcpExemptSource('ccp-tab', isVisible);
    return () => setCcpExemptSource('ccp-tab', false);
  }, [isVisible, setCcpExemptSource]);

  useEffect(() => {
    setCcpExemptSource('ccp-pip', pipOpen);
    return () => setCcpExemptSource('ccp-pip', false);
  }, [pipOpen, setCcpExemptSource]);

  const ccpHeartbeatMode = pipOpen ? 'CCP_PIP' : 'CCP_TAB';
  const ccpHeartbeatActive = pipOpen || Boolean(isVisible && viewMode === 'detail');
  useUsageHeartbeat({
    active: ccpHeartbeatActive,
    mode: ccpHeartbeatMode,
    customerName: selectedCenter,
    streamOk: streamConnected,
    requireVisible: !pipOpen,
  });

  const reloadOnce = useCallback(async () => {
    try {
      const s = await api.getCcpSummary();
      setSummary(s);
      if (selectedCenter && (!s.restrictedToAssigned || s.centers.some((c) => c.customerName === selectedCenter))) {
        const d = await api.getCcpCenterDetail(selectedCenter);
        setCenterDetail(d);
        appendTrendSample(s, d, selectedCenter);
      } else {
        setCenterDetail(null);
        appendTrendSample(s, null, '');
      }
    } catch (e: any) {
      notify(e.message, 'err');
    }
  }, [selectedCenter, notify, appendTrendSample]);

  useEffect(() => {
    if (!streamActive) {
      setStreamConnected(false);
      setStreamError('');
      return;
    }
    setTrendPoints([]);
    const stop = subscribeCcpStream(
      selectedCenter,
      (ev) => {
        if (ev.summary) setSummary(ev.summary);
        if (selectedCenter && ev.centerDetail) {
          setCenterDetail(ev.centerDetail);
          appendTrendSample(ev.summary || null, ev.centerDetail, selectedCenter);
        } else if (!selectedCenter) {
          setCenterDetail(null);
          if (ev.summary) appendTrendSample(ev.summary, null, '');
        }
      },
      (active, err) => {
        setStreamConnected(active);
        setStreamError(err || '');
        if (!active && err && err !== '인증 만료') {
          trackUsageEvent({
            category: 'STREAM',
            eventType: 'CCP_STREAM_ERROR',
            customerName: selectedCenter,
            dedupeMs: 30_000,
          });
        }
      }
    );
    return stop;
  }, [streamActive, selectedCenter, appendTrendSample]);

  useEffect(() => {
    if (!pipTarget || pipTarget.win.closed) return;
    const observer = new MutationObserver(() => {
      const theme = document.documentElement.getAttribute('data-theme');
      if (theme && !pipTarget.win.closed) {
        pipTarget.win.document.documentElement.setAttribute('data-theme', theme);
      }
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, [pipTarget]);

  useEffect(() => {
    return () => {
      if (pipTarget && !pipTarget.win.closed) {
        try {
          pipTarget.win.close();
        } catch {}
      }
    };
  }, [pipTarget]);

  const handleSelectCenter = (cname: string) => {
    if (isCenterRestricted || summary?.restrictedToAssigned) {
      const allowed = summary?.centers?.map((c) => c.customerName) || user?.assignedCustomers || [];
      if (!cname || !allowed.includes(cname)) return;
    }
    setSelectedCenter(cname);
    if (!cname) setCenterDetail(null);
    onSavePrefs({ ...prefs, ccpSelectedCustomer: cname });
    trackUsageEvent({
      category: 'CCP',
      eventType: 'CCP_SWITCH_CENTER',
      customerName: cname,
    });
  };

  const openWidgetWindow = async (targetCenterOverride?: string) => {
    const targetCenter = targetCenterOverride !== undefined ? targetCenterOverride : selectedCenter;
    if (pipTarget && !pipTarget.win.closed) {
      try {
        if (targetCenterOverride !== undefined && targetCenter !== selectedCenter) {
          setSelectedCenter(targetCenter);
        }
        pipTarget.win.focus();
        return;
      } catch {}
    }

    const dpip = (window as any).documentPictureInPicture;
    if (dpip && typeof dpip.requestWindow === 'function') {
      try {
        const pipWin: Window = await dpip.requestWindow({
          width: 580,
          height: 360,
          disallowReturnToOpener: true,
        });
        copyStylesAndTheme(document, pipWin.document);
        pipWin.document.title = `실시간 모니터링 - ${targetCenter || '전체 센터'}`;
        const host = pipWin.document.createElement('div');
        host.style.height = '100vh';
        host.style.width = '100%';
        pipWin.document.body.innerHTML = '';
        pipWin.document.body.appendChild(host);

        pipWin.addEventListener('pagehide', () => {
          setPipTarget((cur) => (cur?.win === pipWin ? null : cur));
        });
        setPipTarget({ win: pipWin, host });
        trackUsageEvent({
          category: 'CCP',
          eventType: 'CCP_LAUNCH_PIP',
          customerName: targetCenter,
        });
        return;
      } catch {
        // Fallback to standalone popup below
      }
    }

    const url = `/?mode=ccp-widget${targetCenter ? `&center=${encodeURIComponent(targetCenter)}` : ''}`;
    const pop = window.open(
      url,
      'call_infra_ccp_widget_popup',
      'popup=yes,width=600,height=380,resizable=yes,scrollbars=yes'
    );
    if (pop) {
      pop.focus();
      trackUsageEvent({
        category: 'CCP',
        eventType: 'CCP_LAUNCH_WIDGET',
        customerName: targetCenter,
        dedupeMs: 10_000,
      });
    } else {
      notify('브라우저 팝업 차단을 해제한 후 다시 시도하세요.', 'warn');
    }
  };

  const handleOpenDetail = () => {
    let targetCenter = '';
    if (isCenterRestricted) {
      const scopedCenter = user?.assignedCustomers?.[0] || summary?.centers?.[0]?.customerName || '';
      targetCenter = scopedCenter;
      setSelectedCenter(scopedCenter);
    } else if (!pipTarget || pipTarget.win.closed) {
      setSelectedCenter('');
    } else {
      targetCenter = selectedCenter;
    }
    setViewMode('detail');
    trackUsageEvent({
      category: 'CCP',
      eventType: 'CCP_OPEN_DETAIL',
      customerName: targetCenter,
    });
  };

  const handleLaunchWidgetFromLanding = () => {
    if (isCenterRestricted) {
      const scopedCenter = user?.assignedCustomers?.[0] || summary?.centers?.[0]?.customerName || '';
      if (!scopedCenter) {
        api
          .getCcpSummary()
          .then((s) => {
            setSummary(s);
            const liveCenter = s.centers?.[0]?.customerName || '';
            if (!liveCenter) {
              notify('배정된 소속 센터가 없어 CCP 위젯을 실행할 수 없습니다. 관리자에게 담당 센터 배정을 요청하세요.', 'warn');
              return;
            }
            setSelectedCenter(liveCenter);
            void openWidgetWindow(liveCenter);
          })
          .catch((e: any) => notify(e?.message || '소속 센터 확인에 실패했습니다.', 'err'));
        return;
      }
      setSelectedCenter(scopedCenter);
      void openWidgetWindow(scopedCenter);
      return;
    }
    if (!pipTarget || pipTarget.win.closed) {
      setSelectedCenter('');
    }
    void openWidgetWindow('');
  };

  const restrictedMode = Boolean(isCenterRestricted || summary?.restrictedToAssigned);

  const warnWaitCount = prefs.ccpWarnWaiting || summary?.thresholds?.warnWaitingCalls || 3;
  const warnWaitSec = prefs.ccpWarnWaitSec || summary?.thresholds?.warnMaxWaitSeconds || 30;
  const warnSla = prefs.ccpWarnSla || summary?.thresholds?.warnSlaPercent || 85;
  const showCharts = prefs.ccpShowCharts !== false;

  // Main CCP tab displays a clean fixed portal dashboard view, independent of widget settings
  const pageBlocks: CcpBlockId[] = !selectedCenter
    ? ['kpi', 'centers']
    : ['kpi', 'queues', 'agents', 'calls', 'sla'];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      {viewMode === 'landing' ? (
        <>
          <div className="sub-header">
            <div className="block-title-group">
              <span className="block-title">실시간 모니터링</span>
              <CcpBlockExpandModal
        open={expandedBlock !== null}
        blockId={expandedBlock}
        selectedCenter={selectedCenter}
        summary={summary}
        centerDetail={centerDetail}
        nowSec={nowSec}
        favoriteCustomers={prefs.favoriteCustomers}
        warnWaitCount={warnWaitCount}
        warnWaitSec={warnWaitSec}
        warnSla={warnSla}
        onSelectCenter={!selectedCenter ? handleSelectCenter : undefined}
        onClose={() => setExpandedBlock(null)}
      />

      {pipTarget && !pipTarget.win.closed && (
                <span className={`pill ${streamConnected ? 'ok' : 'warn'}`}>
                  <span className="dot" />
                  위젯 {streamConnected ? 'LIVE' : '연결중'}
                </span>
              )}
            </div>
          </div>

          <div className="ccp-entry-screen">
            <div className="ccp-entry-actions">
              <button type="button" className="ccp-entry-btn is-detail" onClick={handleOpenDetail}>
                <div className="ccp-entry-icon">
                  <MonitorSidebarIcon />
                </div>
                <div className="ccp-entry-copy">
                  <span className="ccp-entry-label">상세보기</span>
                  <span className="ccp-entry-sub">센터별 큐 · 상담사 실시간 현황</span>
                </div>
                <span className="ccp-entry-pill">
                  <span>대시보드 열기</span>
                  <ArrowRight size={13} />
                </span>
              </button>

              <button
                type="button"
                className="ccp-entry-btn is-widget"
                onClick={handleLaunchWidgetFromLanding}
              >
                <div className="ccp-entry-icon">
                  <Pin size={34} strokeWidth={2} className="ccp-entry-pin-svg" />
                </div>
                <div className="ccp-entry-copy">
                  <span className="ccp-entry-label">위젯실행</span>
                  <span className="ccp-entry-sub">화면 위 고정(Always-on-Top) 뷰</span>
                </div>
                <span className="ccp-entry-pill">
                  <span>위젯 띄우기</span>
                  <ArrowRight size={13} />
                </span>
              </button>
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="sub-header ccp-sub-header">
            <div className="block-title-group" style={{ minWidth: 0, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn xs"
                onClick={() => setViewMode('landing')}
                title="선택 화면으로 돌아가기"
              >
                <ArrowLeft size={12} /> 선택 화면
              </button>
              <span className="block-title">실시간 모니터링</span>
              <span className={`pill ${summary?.statServerConnected && streamConnected ? 'ok' : 'warn'}`}>
                <span className="dot" />
                {summary?.statServerConnected
                  ? (streamConnected ? 'LIVE' : streamError || '연결중')
                  : '오프라인'}
              </span>

              {selectedCenter && !restrictedMode && (
                <button
                  type="button"
                  className="btn xs"
                  onClick={() => handleSelectCenter('')}
                  title="전체 센터 현황으로"
                >
                  <ArrowLeft size={11} /> 전체
                </button>
              )}

              <select
                className="select sm"
                style={{ width: 190 }}
                value={selectedCenter}
                onChange={(e) => handleSelectCenter(e.target.value)}
                disabled={Boolean(restrictedMode && (summary?.centers.length || 0) <= 1)}
              >
                {!restrictedMode && (
                  <option value="">전체 센터 ({summary?.centers.length || 0}개)</option>
                )}
                {restrictedMode && (summary?.centers.length || 0) === 0 && (
                  <option value="">배정된 센터 없음</option>
                )}
                {(summary?.centers || []).map((c) => (
                  <option key={c.customerName} value={c.customerName}>
                    {c.customerName} ({c.loggedInAgents}명 · 대기 {c.waitingCalls})
                  </option>
                ))}
              </select>
            </div>

            <div className="ccp-sub-header-center">
              <button
                type="button"
                className="ccp-widget-cta"
                onClick={() => void openWidgetWindow()}
                title="항상 위(Always-on-Top) 독립 CCP 위젯 창 띄우기"
              >
                <Pin size={15} strokeWidth={2.4} />
                <span>CCP 위젯 창 띄우기</span>
                <Sparkles size={13} />
              </button>
            </div>

            <div className="ccp-sub-header-right">
              <button
                type="button"
                role="switch"
                aria-checked={showCharts}
                className={`prov-switch sm ${showCharts ? 'is-on' : ''}`}
                onClick={() => onSavePrefs({ ...prefs, ccpShowCharts: !showCharts })}
                title="실시간 추이 · 상담사 상태 도넛 · 대기/SLA 비교 그래프 켜기/끄기"
              >
                <BarChart3 size={12} />
                <span className="prov-switch-label">시각화 그래프</span>
                <span className="prov-switch-track">
                  <span className="prov-switch-thumb" />
                </span>
              </button>

              {verifyEnabled && (
                <button
                  type="button"
                  className={`btn sm ${showVerify ? 'primary' : ''}`}
                  onClick={() => setShowVerify((v) => !v)}
                >
                  <GitCompare size={12} /> 비교 검증
                </button>
              )}

              <button type="button" className="btn sm" onClick={reloadOnce} title="새로고침">
                <RefreshCw size={12} />
              </button>
            </div>
          </div>

          <div
            className="ccp-monitor-viewport"
            style={{
              overflow: showCharts ? 'auto' : 'hidden',
            }}
          >
            {restrictedMode && summary && (summary.centers?.length || 0) === 0 ? (
              <div
                className="card"
                style={{
                  margin: 'auto',
                  maxWidth: 440,
                  padding: 28,
                  textAlign: 'center',
                  color: 'var(--muted)',
                  lineHeight: 1.65,
                }}
              >
                <strong style={{ color: 'var(--text)', display: 'block', marginBottom: 6 }}>
                  배정된 소속 센터가 없습니다
                </strong>
                담당 센터가 지정되지 않아 실시간 모니터링을 조회할 수 없습니다.
                <br />
                관리자에게 담당 센터 배정을 요청하세요.
              </div>
            ) : (
              <>
                {verifyEnabled && showVerify && (
                  <div style={{ flexShrink: 0, maxHeight: '42%', overflow: 'auto' }}>
                    <Suspense fallback={<div className="card">검증 모듈 로딩 중...</div>}>
                      <LazyVerifyPanel customerName={selectedCenter} onClose={() => setShowVerify(false)} />
                    </Suspense>
                  </div>
                )}

                {showCharts && (
                  <CcpChartsPanel
                    selectedCenter={selectedCenter}
                    summary={summary}
                    centerDetail={centerDetail}
                    trendPoints={trendPoints}
                    warnWaitCount={warnWaitCount}
                    warnSla={warnSla}
                    onSelectCenter={!selectedCenter ? handleSelectCenter : undefined}
                  />
                )}

                <div style={{ flex: 1, minHeight: showCharts ? 460 : 0, display: 'flex', flexDirection: 'column' }}>
                  <CcpWidgetCanvas
                    workspace={portalWorkspace}
                    selectedCenter={selectedCenter}
                    summary={summary}
                    centerDetail={centerDetail}
                    nowSec={nowSec}
                    favoriteCustomers={prefs.favoriteCustomers}
                    warnWaitCount={warnWaitCount}
                    warnWaitSec={warnWaitSec}
                    warnSla={warnSla}
                    layoutMode="portal-grid"
                    locked
                    allowCenterRowClick={!selectedCenter}
                    blockIdsOverride={pageBlocks}
                    onSelectCenter={handleSelectCenter}
                    onUpdateWorkspace={() => {}}
                    onExpandBlock={(bid) => setExpandedBlock(bid)}
                  />
                </div>
              </>
            )}
          </div>
        </>
      )}

      <CcpBlockExpandModal
        open={expandedBlock !== null}
        blockId={expandedBlock}
        selectedCenter={selectedCenter}
        summary={summary}
        centerDetail={centerDetail}
        nowSec={nowSec}
        favoriteCustomers={prefs.favoriteCustomers}
        warnWaitCount={warnWaitCount}
        warnWaitSec={warnWaitSec}
        warnSla={warnSla}
        onSelectCenter={!selectedCenter ? handleSelectCenter : undefined}
        onClose={() => setExpandedBlock(null)}
      />

      {pipTarget &&
        !pipTarget.win.closed &&
        createPortal(
          <CcpDetachedWidgetView
            isPip
            prefs={prefs}
            summary={summary}
            centerDetail={centerDetail}
            selectedCenter={selectedCenter}
            streamConnected={streamConnected}
            nowSec={nowSec}
            warnWaitCount={warnWaitCount}
            warnWaitSec={warnWaitSec}
            warnSla={warnSla}
            onSelectCenter={handleSelectCenter}
            onSavePrefs={onSavePrefs}
          />,
          pipTarget.host
        )}
    </div>
  );
};
