import { useEffect, useRef } from 'react';
import { api, getStoredToken } from '../api/client';
import { UsageMode } from '../types/portal';

const recentEvents = new Map<string, number>();

/** Fire-and-forget feature event tracking (silently ignores network/auth errors). */
export function trackUsageEvent(payload: {
  category: 'CCP' | 'MENU' | 'SELF_SERVICE' | 'STREAM';
  eventType: string;
  targetKey?: string;
  customerName?: string;
  count?: number;
  dedupeMs?: number;
}) {
  if (!getStoredToken()) return;
  const dedupeMs = payload.dedupeMs ?? 1500;
  if (dedupeMs > 0) {
    const key = `${payload.category}|${payload.eventType}|${payload.targetKey || ''}|${payload.customerName || ''}`;
    const now = Date.now();
    const prev = recentEvents.get(key) || 0;
    if (now - prev < dedupeMs) return;
    recentEvents.set(key, now);
  }
  void api
    .sendUsageEvent({
      category: payload.category,
      eventType: payload.eventType,
      targetKey: payload.targetKey || '',
      customerName: payload.customerName || '',
      count: payload.count ?? 1,
    })
    .catch(() => {});
}

export interface UsageHeartbeatOptions {
  active: boolean;
  mode: UsageMode;
  customerName?: string;
  streamOk?: boolean;
  /** Require tab visibility (true for in-tab pages; false for PiP/standalone widget which can stay visible while opener tab is hidden). */
  requireVisible?: boolean;
  /** Optional guard function checked right before sending (e.g., recent user interaction for PORTAL_ACTIVE). */
  shouldSend?: () => boolean;
}

/**
 * Periodically reports active usage heartbeats:
 * - First heartbeat after 15s (deltaSeconds: 15) so short checks still register accurately.
 * - Subsequent heartbeats every 60s (deltaSeconds: 60).
 * Server-side 40s dedupe prevents double-counting across duplicate tabs.
 */
export function useUsageHeartbeat(opts: UsageHeartbeatOptions) {
  const optsRef = useRef(opts);
  optsRef.current = opts;

  useEffect(() => {
    if (!opts.active) return;
    let disposed = false;
    let intervalId: number | null = null;

    const send = (deltaSeconds: number) => {
      if (disposed || !getStoredToken()) return;
      const cur = optsRef.current;
      if (!cur.active) return;
      if (cur.requireVisible && document.visibilityState !== 'visible') return;
      if (cur.shouldSend && !cur.shouldSend()) return;
      void api
        .sendUsageHeartbeat({
          mode: cur.mode,
          customerName: cur.customerName || '',
          deltaSeconds,
          streamOk: cur.streamOk,
        })
        .catch(() => {});
    };

    const initialTimer = window.setTimeout(() => {
      send(15);
      if (!disposed) {
        intervalId = window.setInterval(() => send(60), 60_000);
      }
    }, 15_000);

    return () => {
      disposed = true;
      window.clearTimeout(initialTimer);
      if (intervalId !== null) window.clearInterval(intervalId);
    };
  }, [opts.active, opts.mode]);
}
