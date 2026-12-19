import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getJson } from '../api';
import { useAuth } from '../auth';
import { formatDateTime } from '../components/BookingForm';

export default function Dashboard() {
  const { user, canManageRooms } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let active = true;
    const bookingsUrl = user.id ? '/api/users/' + user.id + '/bookings' : '/api/bookings';
    Promise.all([getJson(bookingsUrl), getJson('/api/rooms')])
      .then(([bookings, rooms]) => {
        if (active) setData({ bookings, rooms });
      })
      .catch(err => { if (active) setError(err); });
    return () => { active = false; };
  }, [user.id]);

  return (
    <section>
      <div className="page-heading"><h1>Личный кабинет</h1></div>
      <div className="dashboard-account">
        <h2>{user.name}</h2>
        {user.email && <p>Почта: {user.email}</p>}
        <p>Вы вошли в систему. Вам доступны функции в соответствии с вашей ролью.</p>
        <div className="hero-actions">
          <Link className="button" to="/catalog">Каталог комнат</Link>
          {canManageRooms && <Link className="button button-secondary" to="/add">Добавить комнату</Link>}
          {canManageRooms && <a className="button button-secondary" href={__BOOKING_BACKEND__ + '/archive'}>Архив изменений</a>}
          {user.role === 'superadmin' && (
            <a className="button button-secondary" href={__BOOKING_BACKEND__ + '/api-check?resource=users'}>Управление пользователями</a>
          )}
        </div>
      </div>
      <h2>{user.id ? 'Мои бронирования' : 'Бронирования в системе'}</h2>
      {error && <p role="alert" className="form-warning">{error.message}</p>}
      {!data && !error && <p role="status">Загрузка бронирований…</p>}
      {data && (
        <div className="table-wrap">
          <table className="resource-table booking-table">
            <thead><tr><th>Комната</th><th>Начало</th><th>Окончание</th><th>Статус</th></tr></thead>
            <tbody>
              {data.bookings.map(booking => (
                <tr key={booking.id}>
                  <td><Link to={'/catalog/' + booking.roomId}>{data.rooms.find(room => room.id === booking.roomId)?.name}</Link></td>
                  <td>{formatDateTime(booking.startsAt)}</td><td>{formatDateTime(booking.endsAt)}</td>
                  <td>{booking.status === 'active' ? 'Активно' : 'Отменено'}</td>
                </tr>
              ))}
              {data.bookings.length === 0 && <tr><td colSpan={4}>Бронирований пока нет.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
