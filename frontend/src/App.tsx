import React, { useEffect } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { ToastProvider } from './components/Toast';
import { LoginPage } from './pages/LoginPage';
import { PortalShell } from './components/PortalShell';
import { CcpStandaloneWidgetPage } from './pages/CcpStandaloneWidgetPage';

const Gate: React.FC = () => {
  const { user, loading } = useAuth();
  const isWidgetMode =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('mode') === 'ccp-widget';

  useEffect(() => {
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
      topmost.click();
    };
    window.addEventListener('keydown', onGlobalKeyDown);
    return () => window.removeEventListener('keydown', onGlobalKeyDown);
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
        Call Infra Portal 인증 확인 중...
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
          <Gate />
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  );
};

export default App;
