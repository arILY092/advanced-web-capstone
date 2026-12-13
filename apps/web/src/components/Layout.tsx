import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';
import { NotificationBell } from './NotificationBell';

const roleRu = { PATIENT: 'Пациент', DOCTOR: 'Врач', ADMIN: 'Администратор' } as const;

export function Layout() {
  const { user, logout } = useAuth();
  const nav = useNavigate();
  return (
    <>
      <a className="skip" href="#main">
        К содержимому
      </a>
      <header className="topbar">
        <strong className="brand">🩺 Клиника</strong>
        {user && (
          <nav aria-label="Основная навигация">
            {user.role === 'PATIENT' && <NavLink to="/slots">Запись</NavLink>}
            <NavLink to="/appointments">{user.role === 'PATIENT' ? 'Мои записи' : 'Записи'}</NavLink>
            {user.role !== 'PATIENT' && <NavLink to="/schedule">Расписание</NavLink>}
            {user.role === 'ADMIN' && <NavLink to="/admin">Администрирование</NavLink>}
            <NavLink to="/notifications">Уведомления</NavLink>
          </nav>
        )}
        <div className="spacer" />
        {user && (
          <div className="userbox">
            <NotificationBell />
            <span>
              {user.fullName} · <em>{roleRu[user.role]}</em>
            </span>
            <button
              className="link"
              onClick={async () => {
                await logout();
                nav('/login');
              }}
            >
              Выйти
            </button>
          </div>
        )}
      </header>
      <main id="main">
        <Outlet />
      </main>
    </>
  );
}
