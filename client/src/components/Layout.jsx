import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useState } from 'react';
import { useAuth } from '../auth';
import ErrorDialog from './ErrorDialog';

function linkClass({ isActive }) {
  return isActive ? 'nav-link active' : 'nav-link';
}

export default function Layout() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, canManageRooms, logout, loading } = useAuth();
  const [error, setError] = useState(null);

  async function onLogout() {
    try {
      await logout();
      navigate('/login', { replace: true });
    } catch (err) {
      setError(err);
    }
  }

  return (
    <div className="app">
      <header className="site-header">
        <div className="container header-inner">
          <div className="header-left">
            <NavLink className="site-title" to="/" end>Бронирование ресурсов</NavLink>
            <nav aria-label="Разделы сайта">
              <NavLink to="/" end className={linkClass}>Главная</NavLink>
              <NavLink to="/catalog" className={linkClass}>Каталог</NavLink>
              {canManageRooms && <NavLink to="/add" className={linkClass}>Добавить комнату</NavLink>}
              <NavLink to="/about" className={linkClass}>О проекте</NavLink>
              <NavLink to="/dashboard" className={linkClass}>Кабинет</NavLink>
              <a className="nav-link" href="/api-docs/">Swagger</a>
              {user
                ? <button className="nav-logout nav-link" onClick={onLogout}>Выход</button>
                : <>
                  <NavLink to="/login" className={linkClass}>Вход</NavLink>
                  <NavLink to="/register" className={linkClass}>Регистрация</NavLink>
                </>}
            </nav>
          </div>
          <span className="account-label">{loading ? 'Проверка сессии…' : user?.email || user?.name || 'Гость'}</span>
        </div>
      </header>
      <main className="container main-content">
        <p className="route-path">{location.pathname}{location.search}</p>
        <Outlet />
      </main>
      <footer className="site-footer">
        <div className="container">Бронирование ресурсов · React Router v6</div>
      </footer>
      {error && <ErrorDialog title="Не удалось выйти" error={error} onClose={() => setError(null)} />}
    </div>
  );
}
