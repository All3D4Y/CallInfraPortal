import React from 'react';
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
