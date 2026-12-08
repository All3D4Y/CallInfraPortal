import React from 'react';
import { UnusedResourceItemDto } from '../types/portal';

interface Props {
  item?: UnusedResourceItemDto | null;
  showStage?: boolean;
  compact?: boolean;
}

export function buildUnusedTooltip(item: UnusedResourceItemDto): string {
  const parts: string[] = [];
  parts.push(`상태: ${item.stageLabel} (${item.idleLabel})`);
  if (item.lastActiveAt) {
    parts.push(`최종 활동: ${item.lastActiveAt}`);
  } else {
    parts.push(`최근 ${item.capDays}일 내 기록 없음`);
  }
  if (item.lastRecAt) {
    parts.push(`녹취: ${item.lastRecAt}${item.recCountWindow ? ` (${item.recCountWindow}건)` : ''}`);
  }
  if (item.lastApLoginAt) {
    parts.push(`AP 로그인: ${item.lastApLoginAt}${item.apLoginWindow ? ` (${item.apLoginWindow}건)` : ''}`);
  }
  if (item.lastCtiSeenAt) {
    parts.push(`CTI 감지: ${item.lastCtiSeenAt}`);
  }
  return parts.join('\n');
}

export const UnusedIdleBadge: React.FC<Props> = ({ item, showStage = false, compact = false }) => {
  if (!item) {
    return (
      <span style={{ fontSize: 11, color: 'var(--muted)' }} title="수집된 활동 이력 없음">
        -
      </span>
    );
  }

  const color = item.stageColor || '#64748b';
  return (
    <span
      title={buildUnusedTooltip(item)}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        padding: compact ? '1px 7px' : '2px 8px',
        borderRadius: 999,
        fontSize: compact ? 11 : 11.5,
        fontWeight: 700,
        lineHeight: 1.35,
        whiteSpace: 'nowrap',
        border: `1px solid color-mix(in srgb, ${color} 46%, transparent)`,
        background: `color-mix(in srgb, ${color} 15%, transparent)`,
        color: `color-mix(in srgb, ${color} 88%, var(--text))`,
      }}
    >
      <span
        style={{
          width: 6,
          height: 6,
          borderRadius: '50%',
          background: color,
          flexShrink: 0,
        }}
      />
      <span>{item.idleLabel}</span>
      {showStage && !item.recentlyCreated && (
        <span style={{ opacity: 0.82, fontWeight: 600 }}>· {item.stageLabel}</span>
      )}
    </span>
  );
};
