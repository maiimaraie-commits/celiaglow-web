import type { ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import Layout from './components/Layout';
import SetupNotice from './components/SetupNotice';
import LoginPage from './pages/LoginPage';
import AppointmentsPage from './pages/AppointmentsPage';

function RequireAuth({ children }: { children: ReactNode }) {
  const { status } = useAuth();

  if (status === 'loading') {
    return (
      <div className="center-screen">
        <div className="loader-card">
          <span className="spinner" aria-hidden="true" />
          <p>جارٍ التحقّق من الجلسة…</p>
        </div>
      </div>
    );
  }

  if (status === 'unconfigured') {
    return <SetupNotice />;
  }

  if (status === 'signedOut') {
    return <Navigate to="/login" replace />;
  }

  return <>{children}</>;
}

function GuestOnly({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  if (status === 'signedIn') return <Navigate to="/appointments" replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route
            path="/login"
            element={
              <GuestOnly>
                <LoginPage />
              </GuestOnly>
            }
          />
          <Route
            element={
              <RequireAuth>
                <Layout />
              </RequireAuth>
            }
          >
            <Route path="/" element={<Navigate to="/appointments" replace />} />
            <Route path="/appointments" element={<AppointmentsPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
