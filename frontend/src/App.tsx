import React from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { ToastProvider } from './components/Toast';
import { LoginPage } from './pages/LoginPage';
import { PortalShell } from './components/PortalShell';

const Gate: React.FC = () => {
  const { user, loading } = useAuth();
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
  return user ? <PortalShell /> : <LoginPage />;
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
