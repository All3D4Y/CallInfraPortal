import React, { createContext, useCallback, useContext, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

export type ToastKind = 'info' | 'ok' | 'warn' | 'err';

interface ToastItem {
  id: number;
  kind: ToastKind;
  message: string;
}

interface ToastContextValue {
  notify: (message: string, kind?: ToastKind) => void;
}

const ToastContext = createContext<ToastContextValue>({ notify: () => {} });

let nextToastId = 1;

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [items, setItems] = useState<ToastItem[]>([]);

  const notify = useCallback((message: string, kind: ToastKind = 'info') => {
    const id = nextToastId++;
    setItems((prev) => [...prev.slice(-4), { id, kind, message }]);
    setTimeout(() => {
      setItems((prev) => prev.filter((x) => x.id !== id));
    }, 3600);
  }, []);

  const dismiss = (id: number) => setItems((prev) => prev.filter((x) => x.id !== id));

  return (
    <ToastContext.Provider value={{ notify }}>
      {children}
      <div
        style={{
          position: 'fixed',
          top: 58,
          right: 16,
          zIndex: 2000,
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
          maxWidth: 420,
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
                padding: '9px 12px',
                borderRadius: 8,
                background: palette.bg,
                color: palette.fg,
                border: `1px solid ${palette.bd}`,
                boxShadow: '0 8px 24px rgba(0,0,0,0.22)',
                fontSize: 12.5,
                fontWeight: 600,
              }}
            >
              {t.kind === 'ok' ? (
                <CheckCircle2 size={16} />
              ) : t.kind === 'warn' || t.kind === 'err' ? (
                <AlertCircle size={16} />
              ) : (
                <Info size={16} />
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
