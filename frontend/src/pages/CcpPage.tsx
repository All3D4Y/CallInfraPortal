import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  ExternalLink,
  GitCompare,
  Lock,
  Minus,
  Pin,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Unlock,
} from 'lucide-react';
import { api, subscribeCcpStream } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import {
  CcpBlockId,
  CcpCenterDetailDto,
  CcpSummaryResponse,
  CcpWorkspaceConfig,
} from '../types/portal';
import { clampNum } from '../utils/ccpGridLayout';
import { UserPreferences } from '../utils/userPrefs';
import { CcpWidgetCanvas } from '../components/ccp/CcpWidgetCanvas';
import { CcpDetachedWidgetView } from '../components/ccp/CcpDetachedWidgetView';
import { CcpCustomizerModal } from '../components/modals/CcpCustomizerModal';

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

  // Popup Customizer Modal state
  const [customizerOpen, setCustomizerOpen] = useState(false);
  const [customizerBlock, setCustomizerBlock] = useState<CcpBlockId | undefined>(undefined);

  // Optional detachable verification module toggle
  const [verifyEnabled, setVerifyEnabled] = useState(false);
  const [showVerify, setShowVerify] = useState(false);

  // Always-on-Top Document Picture-in-Picture React Portal state
  const [pipTarget, setPipTarget] = useState<PipTarget | null>(null);

  const ws = prefs.ccpWorkspace;

  useEffect(() => {
    api
      .health()
      .then((h) => setVerifyEnabled(Boolean(h.ccpVerifyEnabled)))
      .catch(() => {});
  }, []);

  // 1-second tick for live count-up timers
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

  // Subscribe to SSE stream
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

  // Keep PiP window theme synced with main portal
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

  // Cleanup PiP window on unmount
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

  const handleUpdateWorkspace = (nextWs: CcpWorkspaceConfig) => {
    onSavePrefs({
      ...prefs,
      ccpWidgets: {
        queues: nextWs.blocks.queues.visible,
        agents: nextWs.blocks.agents.visible,
        calls: nextWs.blocks.calls.visible,
        sla: nextWs.blocks.sla.visible,
      },
      ccpWorkspace: nextWs,
    });
  };

  const openStandalonePopup = () => {
    const url = `/?mode=ccp-widget${selectedCenter ? `&center=${encodeURIComponent(selectedCenter)}` : ''}`;
    const pop = window.open(
      url,
      'call_infra_ccp_widget_popup',
      'popup=yes,width=840,height=560,resizable=yes,scrollbars=yes'
    );
    if (pop) {
      pop.focus();
      notify('독립 CCP 위젯 창을 열었습니다. 크기 조절 및 모니터 배치가 가능합니다.', 'info');
    } else {
      notify('브라우저 팝업 차단을 해제한 후 다시 시도하세요.', 'warn');
    }
  };

  const openAlwaysOnTopWidget = async () => {
    if (pipTarget && !pipTarget.win.closed) {
      try {
        pipTarget.win.focus();
        return;
      } catch {}
    }

    const dpip = (window as any).documentPictureInPicture;
    if (dpip && typeof dpip.requestWindow === 'function') {
      try {
        const pipWin: Window = await dpip.requestWindow({ width: 780, height: 520 });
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
        notify('항상 위(Always-on-Top) 커스텀 CCP 위젯 창이 열렸습니다.', 'ok');
        return;
      } catch {
        // Fallback to standalone popup below
      }
    }
    openStandalonePopup();
  };

  const warnWaitCount = prefs.ccpWarnWaiting || summary?.thresholds?.warnWaitingCalls || 3;
  const warnWaitSec = prefs.ccpWarnWaitSec || summary?.thresholds?.warnMaxWaitSeconds || 30;
  const warnSla = prefs.ccpWarnSla || summary?.thresholds?.warnSlaPercent || 85;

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

          {selectedCenter && !summary?.restrictedToAssigned && (
            <button
              type="button"
              className="btn xs"
              onClick={() => handleSelectCenter('')}
              title="전체 센터 현황으로 돌아가기"
            >
              <ArrowLeft size={11} /> 전체 센터
            </button>
          )}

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
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
            <button
              type="button"
              className="btn xs"
              title="위젯 폰트 작게"
              onClick={() =>
                handleUpdateWorkspace({ ...ws, fontSizePx: clampNum(ws.fontSizePx - 1, 9, 22) })
              }
            >
              <Minus size={11} />
            </button>
            <span className="chip mono">{ws.fontSizePx}px</span>
            <button
              type="button"
              className="btn xs"
              title="위젯 폰트 크게"
              onClick={() =>
                handleUpdateWorkspace({ ...ws, fontSizePx: clampNum(ws.fontSizePx + 1, 9, 22) })
              }
            >
              <Plus size={11} />
            </button>
          </div>

          <button
            type="button"
            className="btn sm"
            onClick={() => handleUpdateWorkspace({ ...ws, layoutLocked: !ws.layoutLocked })}
            title={ws.layoutLocked ? '드래그/리사이즈 잠금 해제' : '블록 배치/크기 잠금'}
          >
            {ws.layoutLocked ? <Lock size={12} /> : <Unlock size={12} />}
            {ws.layoutLocked ? '잠금됨' : '드래그 가능'}
          </button>

          <button
            type="button"
            className="btn sm"
            onClick={() => {
              setCustomizerBlock(undefined);
              setCustomizerOpen(true);
            }}
          >
            <SlidersHorizontal size={12} /> 위젯 커스텀 설정
          </button>

          {verifyEnabled && (
            <button
              type="button"
              className={`btn sm ${showVerify ? 'primary' : ''}`}
              onClick={() => setShowVerify((v) => !v)}
            >
              <GitCompare size={12} /> CCPulse+ 비교 검증
            </button>
          )}

          <button type="button" className="btn sm oxe" onClick={openAlwaysOnTopWidget}>
            <Pin size={12} /> 항상 위 위젯 창
          </button>

          <button
            type="button"
            className="btn sm"
            onClick={openStandalonePopup}
            title="독립 브라우저 팝업 창으로 열기 (다중 모니터/브라우저 호환)"
          >
            <ExternalLink size={12} /> 새 창
          </button>

          <button type="button" className="btn sm" onClick={reloadOnce} title="수동 새로고침">
            <RefreshCw size={12} />
          </button>
        </div>
      </div>

      <div
        style={{
          flex: 1,
          minHeight: 0,
          overflow: 'hidden',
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

        <CcpWidgetCanvas
          workspace={ws}
          selectedCenter={selectedCenter}
          summary={summary}
          centerDetail={centerDetail}
          nowSec={nowSec}
          favoriteCustomers={prefs.favoriteCustomers}
          warnWaitCount={warnWaitCount}
          warnWaitSec={warnWaitSec}
          warnSla={warnSla}
          onSelectCenter={handleSelectCenter}
          onUpdateWorkspace={handleUpdateWorkspace}
          onOpenBlockSettings={(blockId) => {
            setCustomizerBlock(blockId);
            setCustomizerOpen(true);
          }}
        />
      </div>

      <CcpCustomizerModal
        open={customizerOpen}
        initialBlock={customizerBlock}
        prefs={prefs}
        onSavePrefs={onSavePrefs}
        onClose={() => setCustomizerOpen(false)}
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
            streamError={streamError}
            nowSec={nowSec}
            warnWaitCount={warnWaitCount}
            warnWaitSec={warnWaitSec}
            warnSla={warnSla}
            onSelectCenter={handleSelectCenter}
            onSavePrefs={onSavePrefs}
            onReloadOnce={reloadOnce}
          />,
          pipTarget.host
        )}
    </div>
  );
};
