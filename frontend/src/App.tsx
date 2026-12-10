import React, { useEffect } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { BackgroundTaskProvider } from './context/BackgroundTaskContext';
import { ThemeProvider } from './context/ThemeContext';
import { ToastProvider } from './components/Toast';
import { LoginPage } from './pages/LoginPage';
import { PortalShell } from './components/PortalShell';
import { CcpStandaloneWidgetPage } from './pages/CcpStandaloneWidgetPage';
import { attachDraggableModalHandlers } from './utils/modalDrag';

const Gate: React.FC = () => {
  const { user, loading } = useAuth();
  const isWidgetMode =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('mode') === 'ccp-widget';

  useEffect(() => {
    // Prevent modal close when a mouse press starts inside a modal (e.g. text selection drag) and releases on backdrop
    let dragStartedInsideModal = false;
    let clearTimer: number | null = null;

    const resetDragFlag = () => {
      if (clearTimer !== null) {
        window.clearTimeout(clearTimer);
        clearTimer = null;
      }
      dragStartedInsideModal = false;
    };

    const onGlobalMouseDownCapture = (e: MouseEvent) => {
      if (clearTimer !== null) {
        window.clearTimeout(clearTimer);
        clearTimer = null;
      }
      const target = e.target instanceof Element ? e.target : null;
      const backdrop = target?.closest('.modal-backdrop') ?? null;
      dragStartedInsideModal = Boolean(
        backdrop && target && !target.classList.contains('modal-backdrop')
      );
    };

    const onGlobalMouseUpCapture = () => {
      if (!dragStartedInsideModal) return;
      if (clearTimer !== null) window.clearTimeout(clearTimer);
      clearTimer = window.setTimeout(() => {
        clearTimer = null;
        dragStartedInsideModal = false;
      }, 0);
    };

    const onGlobalClickCapture = (e: MouseEvent) => {
      if (!dragStartedInsideModal) return;
      const target = e.target instanceof Element ? e.target : null;
      if (target && target.classList.contains('modal-backdrop')) {
        e.stopPropagation();
        resetDragFlag();
      }
    };

    const onGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return;
      const backdrops = Array.from(document.querySelectorAll<HTMLElement>('.modal-backdrop')).filter((el) => {
        const st = window.getComputedStyle(el);
        return st.display !== 'none' && st.visibility !== 'hidden';
      });
      if (backdrops.length === 0) return;

      let topmost = backdrops[0];
      let topZ = Number.parseInt(window.getComputedStyle(topmost).zIndex || '0', 10) || 0;
      for (let i = 1; i < backdrops.length; i++) {
        const el = backdrops[i];
        const z = Number.parseInt(window.getComputedStyle(el).zIndex || '0', 10) || 0;
        if (z >= topZ) {
          topZ = z;
          topmost = el;
        }
      }
      e.preventDefault();
      e.stopPropagation();
      resetDragFlag();
      topmost.click();
    };

    window.addEventListener('mousedown', onGlobalMouseDownCapture, true);
    window.addEventListener('mouseup', onGlobalMouseUpCapture, true);
    window.addEventListener('click', onGlobalClickCapture, true);
    window.addEventListener('blur', resetDragFlag);
    window.addEventListener('keydown', onGlobalKeyDown);
    const detachModalDrag = attachDraggableModalHandlers(window);
    return () => {
      detachModalDrag();
      resetDragFlag();
      window.removeEventListener('mousedown', onGlobalMouseDownCapture, true);
      window.removeEventListener('mouseup', onGlobalMouseUpCapture, true);
      window.removeEventListener('click', onGlobalClickCapture, true);
      window.removeEventListener('blur', resetDragFlag);
      window.removeEventListener('keydown', onGlobalKeyDown);
    };
  }, []);

  if (loading) {
    return (
      <div
        style={{
          height: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'var(--muted)',
          background: 'var(--app-bg)',
        }}
      >
        TelOps 인증 확인 중...
      </div>
    );
  }
  if (!user) return <LoginPage />;
  return isWidgetMode ? <CcpStandaloneWidgetPage /> : <PortalShell />;
};

export const App: React.FC = () => {
  return (
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <BackgroundTaskProvider>
            <Gate />
          </BackgroundTaskProvider>
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  );
};

export default App;
