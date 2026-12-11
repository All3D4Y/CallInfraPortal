import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Clock, Info, X } from 'lucide-react';

export type ToastKind = 'info' | 'ok' | 'warn' | 'err';

export interface ToastNotifyOptions {
  /** Keep visible without auto-timeout until the user interacts (click/type/Escape) or closes it. */
  persistent?: boolean;
  /** Optional icon override. */
  icon?: 'default' | 'clock';
  /** Optional dedupe key; replaces any active toast with the same key. */
  key?: string;
}

interface ToastItem {
  id: number;
  kind: ToastKind;
  message: string;
  createdAt: number;
  persistent?: boolean;
  icon?: 'default' | 'clock';
  key?: string;
}

interface ToastContextValue {
  notify: (message: string, kind?: ToastKind, options?: ToastNotifyOptions) => void;
}

const ToastContext = createContext<ToastContextValue>({ notify: () => {} });

const TOAST_DURATION_MS = 5400; // 1.5x previous 3600ms
let nextToastId = 1;

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [items, setItems] = useState<ToastItem[]>([]);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const timersRef = useRef<Map<number, number>>(new Map());

  const clearTimer = useCallback((id: number) => {
    const tid = timersRef.current.get(id);
    if (tid !== undefined) {
      window.clearTimeout(tid);
      timersRef.current.delete(id);
    }
  }, []);

  const dismiss = useCallback(
    (id: number) => {
      clearTimer(id);
      setItems((prev) => prev.filter((x) => x.id !== id));
    },
    [clearTimer]
  );

  const notify = useCallback(
    (message: string, kind: ToastKind = 'info', options?: ToastNotifyOptions) => {
      const id = nextToastId++;
      const createdAt = performance.now();
      const persistent = Boolean(options?.persistent);
      const icon = options?.icon ?? 'default';
      const dedupeKey = options?.key;
      setItems((prev) => {
        const filtered = dedupeKey
          ? prev.filter((item) => {
              if (item.key === dedupeKey) {
                clearTimer(item.id);
                return false;
              }
              return true;
            })
          : prev;
        return [...filtered.slice(-4), { id, kind, message, createdAt, persistent, icon, key: dedupeKey }];
      });
      if (!persistent) {
        const tid = window.setTimeout(() => {
          timersRef.current.delete(id);
          setItems((prev) => prev.filter((x) => x.id !== id));
        }, TOAST_DURATION_MS);
        timersRef.current.set(id, tid);
      }
    },
    [clearTimer]
  );

  useEffect(() => {
    return () => {
      timersRef.current.forEach((tid) => window.clearTimeout(tid));
      timersRef.current.clear();
    };
  }, []);

  // Dismiss active toasts immediately when the user makes another input (click/pointer or typing)
  useEffect(() => {
    if (items.length === 0) return;

    const dismissOlderThanGrace = (forceAll = false) => {
      const now = performance.now();
      setItems((prev) => {
        let changed = false;
        const kept: ToastItem[] = [];
        for (const t of prev) {
          if (forceAll || now - t.createdAt > 140) {
            clearTimer(t.id);
            changed = true;
          } else {
            kept.push(t);
          }
        }
        return changed ? kept : prev;
      });
    };

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (target && containerRef.current && containerRef.current.contains(target)) {
        return;
      }
      dismissOlderThanGrace(false);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Shift' || e.key === 'Control' || e.key === 'Alt' || e.key === 'Meta') {
        return;
      }
      dismissOlderThanGrace(e.key === 'Escape');
    };

    const onInput = () => {
      dismissOlderThanGrace(false);
    };

    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('input', onInput, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('input', onInput, true);
    };
  }, [items.length, clearTimer]);

  return (
    <ToastContext.Provider value={{ notify }}>
      {children}
      <div
        ref={containerRef}
        style={{
          position: 'fixed',
          top: 58,
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 2000,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 8,
          maxWidth: 'min(480px, calc(100vw - 32px))',
          width: 'auto',
          pointerEvents: 'none',
        }}
      >
        {items.map((t) => {
          const palette =
            t.kind === 'ok'
              ? { bg: 'var(--ok-bg)', fg: 'var(--ok-fg)', bd: 'var(--ok-border)' }
              : t.kind === 'warn'
              ? { bg: 'var(--warn-bg)', fg: 'var(--warn-fg)', bd: 'var(--warn-border)' }
              : t.kind === 'err'
              ? { bg: 'var(--err-bg)', fg: 'var(--err-fg)', bd: 'var(--err-border)' }
              : { bg: 'var(--surface)', fg: 'var(--text)', bd: 'var(--primary)' };
          return (
            <div
              key={t.id}
              style={{
                pointerEvents: 'auto',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                minWidth: 260,
                maxWidth: '100%',
                padding: '10px 14px',
                borderRadius: 10,
                background: palette.bg,
                color: palette.fg,
                border: `1px solid ${palette.bd}`,
                boxShadow: '0 10px 28px rgba(0, 0, 0, 0.24)',
                fontSize: 12.5,
                fontWeight: 600,
              }}
            >
              {t.icon === 'clock' ? (
                <Clock size={16} style={{ flexShrink: 0 }} />
              ) : t.kind === 'ok' ? (
                <CheckCircle2 size={16} style={{ flexShrink: 0 }} />
              ) : t.kind === 'warn' || t.kind === 'err' ? (
                <AlertCircle size={16} style={{ flexShrink: 0 }} />
              ) : (
                <Info size={16} style={{ flexShrink: 0 }} />
              )}
              <span style={{ flex: 1 }}>{t.message}</span>
              <button
                onClick={() => dismiss(t.id)}
                style={{
                  border: 'none',
                  background: 'transparent',
                  color: 'inherit',
                  cursor: 'pointer',
                  padding: 2,
                  display: 'flex',
                  flexShrink: 0,
                }}
              >
                <X size={14} />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
};

export const useToast = () => useContext(ToastContext);
