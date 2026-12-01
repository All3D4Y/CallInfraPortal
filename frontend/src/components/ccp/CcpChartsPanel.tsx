import React, { useMemo, useState } from 'react';
import {
  CcpCenterDetailDto,
  CcpSummaryResponse,
} from '../../types/portal';

export interface CcpTrendPoint {
  tsLabel: string;
  waiting: number;
  onCall: number;
  sla: number;
}

interface Props {
  selectedCenter: string;
  summary: CcpSummaryResponse | null;
  centerDetail: CcpCenterDetailDto | null;
  trendPoints: CcpTrendPoint[];
  warnWaitCount: number;
  warnSla: number;
  onSelectCenter?: (customerName: string) => void;
}

const DONUT_COLORS = {
  wait: 'var(--ccp-chart-wait-end)',
  onCall: 'var(--ccp-chart-call-end)',
  acw: 'var(--ccp-chart-acw-end)',
  notReady: 'var(--ccp-chart-nr-end)',
};

const DONUT_GRADIENTS: Record<string, { id: string; start: string; end: string }> = {
  wait: { id: 'ccpDonutWait', start: 'var(--ccp-chart-wait)', end: 'var(--ccp-chart-wait-end)' },
  onCall: { id: 'ccpDonutCall', start: 'var(--ccp-chart-call)', end: 'var(--ccp-chart-call-end)' },
  acw: { id: 'ccpDonutAcw', start: 'var(--ccp-chart-acw)', end: 'var(--ccp-chart-acw-end)' },
  notReady: { id: 'ccpDonutNr', start: 'var(--ccp-chart-nr)', end: 'var(--ccp-chart-nr-end)' },
};

export const CcpChartsPanel: React.FC<Props> = ({
  selectedCenter,
  summary,
  centerDetail,
  trendPoints,
  warnWaitCount,
  warnSla,
  onSelectCenter,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const activeCenterSummary = useMemo(() => {
    if (!selectedCenter) return null;
    if (centerDetail?.summary?.customerName) return centerDetail.summary;
    return summary?.centers?.find((c) => c.customerName === selectedCenter) || null;
  }, [selectedCenter, centerDetail, summary]);

  const agentCounts = useMemo(() => {
    if (activeCenterSummary) {
      return {
        loggedIn: activeCenterSummary.loggedInAgents || 0,
        wait: activeCenterSummary.waitAgents || 0,
        onCall: activeCenterSummary.onCallAgents || 0,
        acw: activeCenterSummary.acwAgents || 0,
        notReady: activeCenterSummary.notReadyAgents || 0,
      };
    }
    const gt = summary?.globalTotals;
    return {
      loggedIn: gt?.totalLoggedInAgents || 0,
      wait: gt?.totalWaitAgents || 0,
      onCall: gt?.totalOnCallAgents || 0,
      acw: gt?.totalAcwAgents || 0,
      notReady: gt?.totalNotReadyAgents || 0,
    };
  }, [activeCenterSummary, summary]);

  const donutSegments = useMemo(() => {
    const items = [
      { key: 'wait', label: '대기', value: agentCounts.wait, color: DONUT_COLORS.wait },
      { key: 'onCall', label: '통화중', value: agentCounts.onCall, color: DONUT_COLORS.onCall },
      { key: 'acw', label: '후처리', value: agentCounts.acw, color: DONUT_COLORS.acw },
      { key: 'notReady', label: '이석', value: agentCounts.notReady, color: DONUT_COLORS.notReady },
    ];
    const total = Math.max(
      1,
      items.reduce((acc, s) => acc + s.value, 0)
    );
    const radius = 40;
    const circumference = 2 * Math.PI * radius;
    let offset = 0;
    return items.map((item) => {
      const pct = item.value / total;
      const len = pct * circumference;
      const seg = {
        ...item,
        pct: Math.round(pct * 100),
        dasharray: `${len} ${circumference - len}`,
        dashoffset: -offset,
      };
      offset += len;
      return seg;
    });
  }, [agentCounts]);

  const barItems = useMemo(() => {
    if (!selectedCenter) {
      return (summary?.centers || [])
        .slice()
        .sort((a, b) => (b.waitingCalls - a.waitingCalls) || (b.loggedInAgents - a.loggedInAgents))
        .slice(0, 7)
        .map((c) => ({
          id: c.customerName,
          label: c.customerName,
          waiting: c.waitingCalls,
          sla: Math.round(c.slaPercent * 10) / 10,
          subLabel: `응답률 ${Math.round(c.answerRatePercent)}% · ${c.loggedInAgents}명`,
          clickable: Boolean(onSelectCenter),
        }));
    }
    return (centerDetail?.queues || [])
      .slice()
      .sort((a, b) => (b.waitingCalls - a.waitingCalls) || (b.enteredCalls - a.enteredCalls))
      .slice(0, 7)
      .map((q) => ({
        id: q.objectId,
        label: q.label || q.objectId,
        waiting: q.waitingCalls,
        sla: Math.round(q.serviceFactorPercent * 10) / 10,
        subLabel: `인입 ${q.enteredCalls} · 응답 ${q.answeredCalls}`,
        clickable: false,
      }));
  }, [selectedCenter, summary, centerDetail, onSelectCenter]);

  const maxBarWait = useMemo(
    () => Math.max(warnWaitCount || 1, ...barItems.map((b) => b.waiting), 1),
    [barItems, warnWaitCount]
  );

  // Trend chart SVG geometry
  const W = 360;
  const H = 122;
  const padL = 28;
  const padR = 28;
  const padT = 12;
  const padB = 20;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const pts = trendPoints.length > 0
    ? trendPoints
    : [{
        tsLabel: new Date().toTimeString().slice(0, 8),
        waiting: activeCenterSummary?.waitingCalls ?? summary?.globalTotals?.totalWaitingCalls ?? 0,
        onCall: agentCounts.onCall,
        sla: Math.round((activeCenterSummary?.slaPercent ?? summary?.globalTotals?.avgSlaPercent ?? 0) * 10) / 10,
      }];

  const maxWaitScale = Math.max(warnWaitCount + 2, ...pts.map((p) => p.waiting), 4);
  const xFor = (i: number) => (pts.length <= 1 ? padL + plotW / 2 : padL + (i / (pts.length - 1)) * plotW);
  const yWaitFor = (v: number) => padT + plotH - (Math.min(maxWaitScale, Math.max(0, v)) / maxWaitScale) * plotH;
  const ySlaFor = (v: number) => padT + plotH - (Math.min(100, Math.max(0, v)) / 100) * plotH;

  const waitPointsAttr = pts.map((p, i) => `${xFor(i).toFixed(1)},${yWaitFor(p.waiting).toFixed(1)}`).join(' ');
  const slaPointsAttr = pts.map((p, i) => `${xFor(i).toFixed(1)},${ySlaFor(p.sla).toFixed(1)}`).join(' ');
  const waitAreaPath = pts.length > 1
    ? `M ${xFor(0).toFixed(1)},${(padT + plotH).toFixed(1)} L ${pts
        .map((p, i) => `${xFor(i).toFixed(1)},${yWaitFor(p.waiting).toFixed(1)}`)
        .join(' L ')} L ${xFor(pts.length - 1).toFixed(1)},${(padT + plotH).toFixed(1)} Z`
    : '';

  const hovered = hoverIdx !== null && pts[hoverIdx] ? pts[hoverIdx] : pts[pts.length - 1];

  const reasonEntries = useMemo(() => {
    const src = activeCenterSummary?.reasonCounts;
    if (!src) return [];
    return Object.entries(src)
      .filter(([, cnt]) => cnt > 0)
      .sort((a, b) => b[1] - a[1]);
  }, [activeCenterSummary]);

  return (
    <div className="ccp-charts-grid">
      {/* 1. Real-time Waiting Calls & SLA Trend Line */}
      <div className="card ccp-chart-card">
        <div className="ccp-chart-head">
          <span className="block-title" style={{ fontSize: 13 }}>
            실시간 대기호 · SLA 추이 ({selectedCenter || '전체'})
          </span>
          <span className="ccp-portal-card-meta mono">
            {hovered.tsLabel} · 대기 {hovered.waiting}콜 · SLA {hovered.sla}%
          </span>
        </div>

        <div className="ccp-trend-plot">
          <svg viewBox={`0 0 ${W} ${H}`} className="ccp-trend-svg" preserveAspectRatio="none">
            <defs>
              <linearGradient id="ccpWaitGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--ccp-chart-queue-end)" stopOpacity="0.32" />
                <stop offset="100%" stopColor="var(--ccp-chart-queue)" stopOpacity="0.04" />
              </linearGradient>
              <linearGradient id="ccpWaitStroke" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="var(--ccp-chart-queue-end)" />
                <stop offset="100%" stopColor="color-mix(in srgb, var(--primary) 54%, var(--chip-bg))" />
              </linearGradient>
              <linearGradient id="ccpSlaStroke" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="var(--ccp-chart-sla-end)" />
                <stop offset="100%" stopColor="color-mix(in srgb, var(--oxe) 56%, var(--surface))" />
              </linearGradient>
            </defs>

            {[0, 0.5, 1].map((t) => {
              const y = padT + plotH * (1 - t);
              return (
                <g key={t}>
                  <line
                    x1={padL}
                    y1={y}
                    x2={W - padR}
                    y2={y}
                    stroke="var(--border)"
                    strokeOpacity="0.72"
                    strokeDasharray="3 3"
                    strokeWidth="1"
                  />
                  <text x={padL - 4} y={y + 3} textAnchor="end" fontSize="9" fill="var(--muted)">
                    {Math.round(maxWaitScale * t)}
                  </text>
                  <text x={W - padR + 4} y={y + 3} textAnchor="start" fontSize="9" fill="var(--muted)">
                    {Math.round(100 * t)}%
                  </text>
                </g>
              );
            })}

            {hoverIdx !== null && pts[hoverIdx] && (
              <line
                x1={xFor(hoverIdx)}
                y1={padT}
                x2={xFor(hoverIdx)}
                y2={padT + plotH}
                stroke="var(--primary)"
                strokeOpacity="0.38"
                strokeDasharray="2 2"
                strokeWidth="1"
              />
            )}

            {waitAreaPath && <path d={waitAreaPath} fill="url(#ccpWaitGrad)" />}
            {pts.length > 1 && (
              <polyline
                fill="none"
                stroke="url(#ccpSlaStroke)"
                strokeWidth="2"
                strokeDasharray="4 3"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={slaPointsAttr}
              />
            )}
            {pts.length > 1 && (
              <polyline
                fill="none"
                stroke="url(#ccpWaitStroke)"
                strokeWidth="2.3"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={waitPointsAttr}
              />
            )}

            {pts.map((p, i) => (
              <g
                key={`${p.tsLabel}-${i}`}
                onMouseEnter={() => setHoverIdx(i)}
                onMouseLeave={() => setHoverIdx(null)}
                style={{ cursor: 'pointer' }}
              >
                <rect
                  x={xFor(i) - Math.max(6, plotW / Math.max(pts.length * 2, 12))}
                  y={padT}
                  width={Math.max(12, plotW / Math.max(pts.length, 6))}
                  height={plotH}
                  fill="transparent"
                />
                <circle
                  cx={xFor(i)}
                  cy={yWaitFor(p.waiting)}
                  r={hoverIdx === i || i === pts.length - 1 ? 3.5 : 1.8}
                  fill="var(--ccp-chart-queue-end)"
                />
                <circle
                  cx={xFor(i)}
                  cy={ySlaFor(p.sla)}
                  r={hoverIdx === i || i === pts.length - 1 ? 3 : 1.5}
                  fill="var(--ccp-chart-sla-end)"
                />
              </g>
            ))}

            <text x={padL} y={H - 4} fontSize="9" fill="var(--muted)">
              {pts[0].tsLabel}
            </text>
            <text x={W - padR} y={H - 4} textAnchor="end" fontSize="9" fill="var(--muted)">
              {pts[pts.length - 1].tsLabel}
            </text>
          </svg>
        </div>

        <div style={{ display: 'flex', gap: 12, fontSize: 11, color: 'var(--muted)' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <span
              style={{
                width: 14,
                height: 6,
                background: 'linear-gradient(90deg, var(--ccp-chart-queue), var(--ccp-chart-queue-end))',
                border: '1px solid var(--ccp-chart-queue-end)',
                borderRadius: 99,
              }}
            />{' '}
            대기호(콜)
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <span
              style={{
                width: 14,
                height: 6,
                background: 'linear-gradient(90deg, var(--ccp-chart-sla), var(--ccp-chart-sla-end))',
                border: '1px solid var(--ccp-chart-sla-end)',
                borderRadius: 99,
              }}
            />{' '}
            SLA(%)
          </span>
          <span style={{ marginLeft: 'auto', fontVariantNumeric: 'tabular-nums' }} className="mono">
            통화중 {hovered.onCall}명
          </span>
        </div>
      </div>

      {/* 2. Agent State Distribution Donut Chart */}
      <div className="card ccp-chart-card">
        <div className="ccp-chart-head">
          <span className="block-title" style={{ fontSize: 13 }}>상담사 상태 분포</span>
          <span className="chip">{agentCounts.loggedIn}명 로그인</span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flex: 1 }}>
          <svg viewBox="0 0 108 108" style={{ width: 104, height: 104, flexShrink: 0 }}>
            <defs>
              {Object.values(DONUT_GRADIENTS).map((g) => (
                <linearGradient key={g.id} id={g.id} x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor={g.start} />
                  <stop offset="100%" stopColor={g.end} />
                </linearGradient>
              ))}
            </defs>
            <g transform="rotate(-90 54 54)">
              <circle cx="54" cy="54" r="40" fill="none" stroke="var(--surface-alt)" strokeWidth="15" />
              <circle cx="54" cy="54" r="40" fill="none" stroke="var(--border)" strokeOpacity="0.6" strokeWidth="15" />
              {donutSegments.map(
                (seg) =>
                  seg.value > 0 && (
                    <circle
                      key={seg.key}
                      cx="54"
                      cy="54"
                      r="40"
                      fill="none"
                      stroke={`url(#${DONUT_GRADIENTS[seg.key]?.id || 'ccpDonutWait'})`}
                      strokeWidth="15"
                      strokeDasharray={seg.dasharray}
                      strokeDashoffset={seg.dashoffset}
                    />
                  )
              )}
            </g>
            <circle
              cx="54"
              cy="54"
              r="47.5"
              fill="none"
              stroke="color-mix(in srgb, var(--primary) 16%, var(--border))"
              strokeWidth="1"
            />
            <circle
              cx="54"
              cy="54"
              r="32"
              fill="color-mix(in srgb, var(--surface-alt) 50%, var(--surface))"
              stroke="color-mix(in srgb, var(--primary) 16%, var(--border))"
              strokeWidth="1"
            />
            <text
              x="54"
              y="51"
              textAnchor="middle"
              fontSize="15"
              fontWeight="800"
              fill="var(--text)"
              style={{ fontVariantNumeric: 'tabular-nums' }}
            >
              {agentCounts.loggedIn}
            </text>
            <text x="54" y="64" textAnchor="middle" fontSize="9.5" fill="var(--muted)">
              로그인
            </text>
          </svg>

          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 5, fontSize: 11.5 }}>
            {donutSegments.map((seg) => {
              const g = DONUT_GRADIENTS[seg.key];
              return (
                <div key={seg.key} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <span
                      style={{
                        width: 11,
                        height: 11,
                        borderRadius: '50%',
                        background: g ? `linear-gradient(135deg, ${g.start}, ${g.end})` : seg.color,
                        border: `1.5px solid ${seg.color}`,
                      }}
                    />
                    <span>{seg.label}</span>
                  </span>
                  <span className="mono" style={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                    {seg.value}명 <span style={{ color: 'var(--muted)', fontWeight: 500 }}>({seg.pct}%)</span>
                  </span>
                </div>
              );
            })}
            {reasonEntries.length > 0 && (
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 3 }}>
                {reasonEntries.map(([r, cnt]) => (
                  <span key={r} className="chip" style={{ fontSize: 10 }}>
                    {r} {cnt}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 3. Center / Queue Waiting & SLA Bar Comparison */}
      <div className="card ccp-chart-card">
        <div className="ccp-chart-head">
          <span className="block-title" style={{ fontSize: 13 }}>
            {selectedCenter ? '큐 · RoutePoint 대기 및 SLA' : '센터별 대기호 · SLA 비교 (상위 7개)'}
          </span>
          <span className="ccp-portal-card-meta mono">
            SLA 목표 ≥ {warnSla}%
          </span>
        </div>

        {barItems.length === 0 ? (
          <div style={{ padding: 20, textAlign: 'center', color: 'var(--muted)', fontSize: 12 }}>
            표시할 실시간 지표가 없습니다.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {barItems.map((b) => {
              const waitPct = Math.min(100, Math.round((b.waiting / maxBarWait) * 100));
              const slaLow = b.sla > 0 && b.sla < warnSla;
              const waitHigh = b.waiting >= warnWaitCount;
              return (
                <div
                  key={b.id}
                  onClick={() => b.clickable && onSelectCenter?.(b.id)}
                  className={`ccp-bar-row${b.clickable ? ' is-clickable' : ''}`}
                  title={`${b.label} (${b.subLabel})`}
                >
                  <span
                    style={{
                      fontWeight: 700,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {b.label}
                  </span>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                    <div className="ccp-bar-track" style={{ height: 7 }}>
                      <div
                        className="ccp-bar-fill"
                        style={{
                          width: `${waitPct}%`,
                          background: waitHigh
                            ? 'linear-gradient(90deg, var(--ccp-chart-nr), var(--ccp-chart-nr-end))'
                            : 'linear-gradient(90deg, var(--ccp-chart-queue), var(--ccp-chart-queue-end))',
                          boxShadow: waitPct > 0
                            ? `inset 0 0 0 1px ${waitHigh ? 'var(--ccp-chart-nr-end)' : 'var(--ccp-chart-queue-end)'}`
                            : undefined,
                        }}
                      />
                    </div>
                    <div className="ccp-bar-track" style={{ height: 6 }}>
                      <div
                        className="ccp-bar-fill"
                        style={{
                          width: `${Math.min(100, Math.max(0, b.sla))}%`,
                          background: slaLow
                            ? 'linear-gradient(90deg, var(--ccp-chart-call), var(--ccp-chart-call-end))'
                            : 'linear-gradient(90deg, var(--ccp-chart-sla), var(--ccp-chart-sla-end))',
                          boxShadow: b.sla > 0
                            ? `inset 0 0 0 1px ${slaLow ? 'var(--ccp-chart-call-end)' : 'var(--ccp-chart-sla-end)'}`
                            : undefined,
                        }}
                      />
                    </div>
                  </div>
                  <span className="mono" style={{ textAlign: 'right', fontSize: 11, fontVariantNumeric: 'tabular-nums' }}>
                    <strong style={{ color: waitHigh ? 'var(--err-fg)' : 'var(--primary)' }}>{b.waiting}콜</strong>
                    {' · '}
                    <span style={{ color: slaLow ? 'var(--warn-fg)' : 'var(--oxe)', fontWeight: 700 }}>{b.sla}%</span>
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
