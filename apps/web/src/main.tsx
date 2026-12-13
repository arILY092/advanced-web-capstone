import { lazy, StrictMode, Suspense, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, Navigate, RouterProvider } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, useAuth } from './auth';
import type { Role } from './api/client';
import { ApiError } from './api/client';
import { Layout } from './components/Layout';
import { Loading } from './components/ui';
import { LoginPage } from './pages/Login';
import { SlotsPage } from './pages/Slots';
import { AppointmentsPage } from './pages/Appointments';
import { NotificationsPage } from './pages/Notifications';
import './styles.css';

// Страницы врача и администратора загружаются лениво: пациент их код не скачивает.
const SchedulePage = lazy(() => import('./pages/Schedule'));
const AdminPage = lazy(() => import('./pages/Admin'));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // 4xx не повторяем, сетевые сбои и 5xx — до 2 раз.
      retry: (n, e) => !(e instanceof ApiError && e.status < 500) && n < 2,
      refetchOnWindowFocus: false,
    },
  },
});

function Protected({ roles, children }: { roles?: Role[]; children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <Loading />;
  if (!user) return <Navigate to="/login" replace />;
  if (roles && !roles.includes(user.role)) return <p className="alert error">Недостаточно прав для этой страницы.</p>;
  return <Suspense fallback={<Loading />}>{children}</Suspense>;
}

function Home() {
  const { user, loading } = useAuth();
  if (loading) return <Loading />;
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={user.role === 'PATIENT' ? '/slots' : '/appointments'} replace />;
}

const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { path: '/', element: <Home /> },
      { path: '/login', element: <LoginPage mode="login" /> },
      { path: '/register', element: <LoginPage mode="register" /> },
      {
        path: '/slots',
        element: (
          <Protected roles={['PATIENT']}>
            <SlotsPage />
          </Protected>
        ),
      },
      {
        path: '/appointments',
        element: (
          <Protected>
            <AppointmentsPage />
          </Protected>
        ),
      },
      {
        path: '/schedule',
        element: (
          <Protected roles={['DOCTOR', 'ADMIN']}>
            <SchedulePage />
          </Protected>
        ),
      },
      {
        path: '/admin',
        element: (
          <Protected roles={['ADMIN']}>
            <AdminPage />
          </Protected>
        ),
      },
      {
        path: '/notifications',
        element: (
          <Protected>
            <NotificationsPage />
          </Protected>
        ),
      },
      { path: '*', element: <p>Страница не найдена</p> },
    ],
  },
]);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </QueryClientProvider>
  </StrictMode>,
);
