import { Link, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../auth';

export default function PrivateRoute({ children, roles }) {
  const location = useLocation();
  const { user, isAuth, loading } = useAuth();

  if (loading) return <p role="status">Проверка сессии…</p>;

  // Запоминаем запрошенный адрес и возвращаемся к нему после входа.
  if (!isAuth) {
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  }
  if (roles && !roles.includes(user.role)) {
    return (
      <section className="error-panel">
        <p className="error-code">403</p>
        <h1>Недостаточно прав</h1>
        <p>Эта страница доступна администратору и супер-администратору.</p>
        <Link className="button" to="/dashboard">В личный кабинет</Link>
      </section>
    );
  }
  return children;
}
