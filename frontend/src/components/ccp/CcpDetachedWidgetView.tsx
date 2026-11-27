import React, { useState } from 'react';
import {
  ArrowLeft,
  Lock,
  Minus,
  Pin,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Unlock,
} from 'lucide-react';
import {
  CcpBlockId,
  CcpCenterDetailDto,
  CcpSummaryResponse,
  CcpWorkspaceConfig,
} from '../../types/portal';
import { clampNum } from '../../utils/ccpGridLayout';
import { UserPreferences } from '../../utils/userPrefs';
import { CcpWidgetCanvas } from './CcpWidgetCanvas';
import { CcpCustomizerModal } from '../modals/CcpCustomizerModal';

interface Props {
  titlePrefix?: string;
  isPip?: boolean;
  prefs: UserPreferences;
  summary: CcpSummaryResponse | null;
  centerDetail: CcpCenterDetailDto | null;
  selectedCenter: string;
  streamConnected: boolean;
  streamError: string;
  nowSec: number;
  warnWaitCount: number;
  warnWaitSec: number;
  warnSla: number;
  onSelectCenter: (cname: string) => void;
  onSavePrefs: (next: UserPreferences) => void;
  onReloadOnce: () => void;
}

export const CcpDetachedWidgetView: React.FC<Props> = ({
  isPip,
  prefs,
  summary,
  centerDetail,
  selectedCenter,
  streamConnected,
  streamError,
  nowSec,
  warnWaitCount,
  warnWaitSec,
  warnSla,
  onSelectCenter,
  onSavePrefs,
  onReloadOnce,
}) => {
  const [customizerOpen, setCustomizerOpen] = useState(false);
  const [customizerBlock, setCustomizerBlock] = useState<CcpBlockId | undefined>(undefined);

  const ws = prefs.ccpWorkspace;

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

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100vh',
        width: '100%',
        overflow: 'hidden',
        background: 'var(--app-bg)',
        color: 'var(--text)',
      }}
    >
      {/* Compact Widget Toolbar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 6,
          padding: '5px 8px',
          background: 'var(--header-bg)',
          borderBottom: '1px solid var(--border)',
          flexShrink: 0,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, flexWrap: 'wrap' }}>
          <span className="pill ok" style={{ padding: '1px 7px', fontSize: 10.5 }}>
            <Pin size={10} /> {isPip ? '항상 위 위젯' : 'CCP 위젯'}
          </span>

          {selectedCenter && !summary?.restrictedToAssigned && (
            <button
              type="button"
              className="btn xs"
              onClick={() => onSelectCenter('')}
              title="전체 센터 현황으로 돌아가기"
            >
              <ArrowLeft size={11} /> 전체
            </button>
          )}

          <select
            className="select sm"
            style={{ width: 175, height: 24, fontSize: 11.5, padding: '2px 6px' }}
            value={selectedCenter}
            onChange={(e) => onSelectCenter(e.target.value)}
            disabled={Boolean(summary?.restrictedToAssigned && (summary?.centers.length || 0) <= 1)}
          >
            {!summary?.restrictedToAssigned && (
              <option value="">전체 센터 ({summary?.centers.length || 0})</option>
            )}
            {(summary?.centers || []).map((c) => (
              <option key={c.customerName} value={c.customerName}>
                {c.customerName} ({c.loggedInAgents}명 · 대기{c.waitingCalls})
              </option>
            ))}
          </select>

          <span className={`pill ${summary?.statServerConnected && streamConnected ? 'ok' : 'warn'}`} style={{ fontSize: 10.5 }}>
            <span className="dot" />
            {summary?.statServerConnected
              ? (streamConnected ? 'LIVE' : streamError || '연결중')
              : '오프라인'}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
            <button
              type="button"
              className="btn xs"
              title="글자 작게"
              onClick={() =>
                handleUpdateWorkspace({ ...ws, fontSizePx: clampNum(ws.fontSizePx - 1, 9, 22) })
              }
            >
              <Minus size={10} />
            </button>
            <span className="chip mono" style={{ fontSize: 10.5 }}>{ws.fontSizePx}px</span>
            <button
              type="button"
              className="btn xs"
              title="글자 크게"
              onClick={() =>
                handleUpdateWorkspace({ ...ws, fontSizePx: clampNum(ws.fontSizePx + 1, 9, 22) })
              }
            >
              <Plus size={10} />
            </button>
          </div>

          <button
            type="button"
            className="btn xs"
            onClick={() => handleUpdateWorkspace({ ...ws, layoutLocked: !ws.layoutLocked })}
            title={ws.layoutLocked ? '드래그/리사이즈 잠금 해제' : '배치 잠금'}
          >
            {ws.layoutLocked ? <Lock size={11} /> : <Unlock size={11} />}
          </button>

          <button
            type="button"
            className="btn xs primary"
            onClick={() => {
              setCustomizerBlock(undefined);
              setCustomizerOpen(true);
            }}
            title="위젯 열/필터/크기/폰트 커스텀 팝업"
          >
            <SlidersHorizontal size={11} /> 커스텀
          </button>

          <button type="button" className="btn xs" onClick={onReloadOnce} title="수동 새로고침">
            <RefreshCw size={11} />
          </button>
        </div>
      </div>

      {/* Interactive Fill-Window Widget Canvas */}
      <div style={{ flex: 1, minHeight: 0, padding: 6, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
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
          forceCompact={ws.compactMode}
          onSelectCenter={onSelectCenter}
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
    </div>
  );
};
