import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, BarChart3, GitCompare, Pin, RefreshCw, Sparkles } from 'lucide-react';
import { api, subscribeCcpStream } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import { CcpBlockId, CcpCenterDetailDto, CcpSummaryResponse } from '../types/portal';
import { createPortalFixedWorkspace } from '../utils/ccpGridLayout';
import { UserPreferences } from '../utils/userPrefs';
import { CcpWidgetCanvas } from '../components/ccp/CcpWidgetCanvas';
import { CcpDetachedWidgetView } from '../components/ccp/CcpDetachedWidgetView';
import { CcpChartsPanel, CcpTrendPoint } from '../components/ccp/CcpChartsPanel';

// Completely detachable lazy load: only requested when /api/health reports ccpVerifyEnabled=true
const LazyVerifyPanel = React.lazy(() => import('../features/ccp-verify/CcpVerifyPanel'));

interface Props {
  prefs: UserPreferences;
  onSavePrefs: (next: UserPreferences) => void;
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

export const CcpPage: React.FC<Props> = ({ prefs, onSavePrefs }) => {
  const { user } = useAuth();
  const { notify } = useToast();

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
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));

  // Optional detachable verification module toggle
  const [verifyEnabled, setVerifyEnabled] = useState(false);
  const [showVerify, setShowVerify] = useState(false);
  const [trendPoints, setTrendPoints] = useState<CcpTrendPoint[]>([]);

  // Always-on-Top Document Picture-in-Picture React Portal state
  const [pipTarget, setPipTarget] = useState<PipTarget | null>(null);

  const portalWorkspace = useMemo(() => createPortalFixedWorkspace(), []);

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
    if (summary?.restrictedToAssigned && summary.centers.length > 0) {
      if (!selectedCenter || !summary.centers.some((c) => c.customerName === selectedCenter)) {
        setSelectedCenter(summary.centers[0].customerName);
      }
    }
  }, [summary, selectedCenter]);

  const reloadOnce = useCallback(async () => {
    try {
      const s = await api.getCcpSummary();
      setSummary(s);
      if (selectedCenter) {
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
      }
    );
    return stop;
  }, [selectedCenter, appendTrendSample]);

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
    setSelectedCenter(cname);
    if (!cname) setCenterDetail(null);
    onSavePrefs({ ...prefs, ccpSelectedCustomer: cname });
  };

  const openWidgetWindow = async () => {
    if (pipTarget && !pipTarget.win.closed) {
      try {
        pipTarget.win.focus();
        return;
      } catch {}
    }

    const dpip = (window as any).documentPictureInPicture;
    if (dpip && typeof dpip.requestWindow === 'function') {
      try {
        const pipWin: Window = await dpip.requestWindow({ width: 720, height: 480 });
        copyStylesAndTheme(document, pipWin.document);
        pipWin.document.title = `CCP 위젯 - ${selectedCenter || '전체 센터'}`;
        const host = pipWin.document.createElement('div');
        host.style.height = '100vh';
        host.style.width = '100%';
        pipWin.document.body.innerHTML = '';
        pipWin.document.body.appendChild(host);

        pipWin.addEventListener('pagehide', () => {
          setPipTarget((cur) => (cur?.win === pipWin ? null : cur));
        });
        setPipTarget({ win: pipWin, host });
        return;
      } catch {
        // Fallback to standalone popup below
      }
    }

    const url = `/?mode=ccp-widget${selectedCenter ? `&center=${encodeURIComponent(selectedCenter)}` : ''}`;
    const pop = window.open(
      url,
      'call_infra_ccp_widget_popup',
      'popup=yes,width=760,height=500,resizable=yes,scrollbars=yes'
    );
    if (pop) {
      pop.focus();
    } else {
      notify('브라우저 팝업 차단을 해제한 후 다시 시도하세요.', 'warn');
    }
  };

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
      <div className="sub-header ccp-sub-header">
        <div className="block-title-group" style={{ minWidth: 0, flexWrap: 'wrap' }}>
          <span className="block-accent oxe" />
          <span className="block-title">실시간 CCP</span>
          <span className={`pill ${summary?.statServerConnected && streamConnected ? 'ok' : 'warn'}`}>
            <span className="dot" />
            {summary?.statServerConnected
              ? (streamConnected ? 'LIVE' : streamError || '연결중')
              : '오프라인'}
          </span>

          {selectedCenter && !summary?.restrictedToAssigned && (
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
            disabled={Boolean(summary?.restrictedToAssigned && (summary?.centers.length || 0) <= 1)}
          >
            {!summary?.restrictedToAssigned && (
              <option value="">전체 센터 ({summary?.centers.length || 0}개)</option>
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
            onClick={openWidgetWindow}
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
        style={{
          flex: 1,
          minHeight: 0,
          overflow: showCharts ? 'auto' : 'hidden',
          padding: 10,
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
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
          />
        </div>
      </div>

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
