import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { getJson, postJson, sendJson } from '../api';
import { useAuth } from '../auth';
import RoomForm from '../components/RoomForm';
import BookingForm, { formatDateTime } from '../components/BookingForm';
import ErrorDialog from '../components/ErrorDialog';

export default function Room() {
  // Значение динамического сегмента /catalog/:id берём из текущего URL.
  const { id } = useParams();
  if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) {
    return <Navigate to="/404" replace state={{ roomId: id }} />;
  }
  return <RoomDetails key={id} id={id} />;
}

function RoomDetails({ id }) {
  const navigate = useNavigate();
  const { canManageRooms } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [version, setVersion] = useState(0);
  const [editing, setEditing] = useState(false);
  const [bookingEditor, setBookingEditor] = useState(null);
  const [busy, setBusy] = useState(false);
  const path = '/api/rooms/' + id;

  useEffect(() => {
    let active = true;
    setData(null);
    setLoadError(null);
    Promise.all([getJson(path), getJson(path + '/bookings'), getJson('/api/users')])
      .then(([room, bookings, users]) => {
        if (active) setData({ room, bookings, users });
      })
      .catch(err => { if (active) setLoadError(err); });
    return () => { active = false; };
  }, [path, version]);

  if (loadError?.status === 404) return <Navigate to="/404" replace state={{ roomId: id }} />;
  if (loadError) return <p className="form-warning" role="alert">Карточка недоступна. {loadError.message}</p>;
  if (!data) return <p role="status">Загрузка карточки…</p>;

  const { room, bookings, users } = data;

  function reload() {
    setEditing(false);
    setBookingEditor(null);
    setVersion(current => current + 1);
  }

  async function saveRoom(values) {
    const updated = await sendJson('PUT', path, { ...values, revision: room.revision });
    setData(current => ({ ...current, room: updated }));
    setEditing(false);
  }

  async function removeRoom() {
    if (busy || !window.confirm('Удалить комнату «' + room.name + '»?')) return;
    setBusy(true);
    try {
      await sendJson('DELETE', path + '?revision=' + room.revision);
      navigate('/catalog', { replace: true });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  async function saveBooking(values) {
    const booking = bookingEditor.booking;
    const saved = booking
      ? await sendJson('PUT', '/api/bookings/' + booking.id, { ...values, revision: booking.revision })
      : await postJson('/api/bookings', values);
    setData(current => ({ ...current, bookings: booking
      ? current.bookings.map(item => item.id === saved.id ? saved : item)
      : [...current.bookings, saved] }));
    setBookingEditor(null);
  }

  async function changeBooking(booking, cancel) {
    if (busy || !window.confirm(cancel ? 'Отменить бронирование?' : 'Удалить бронирование?')) return;
    setBusy(true);
    try {
      const url = '/api/bookings/' + booking.id + (cancel ? '/cancel' : '') + '?revision=' + booking.revision;
      const updated = await sendJson(cancel ? 'POST' : 'DELETE', url);
      setData(current => ({ ...current, bookings: cancel
        ? current.bookings.map(item => item.id === updated.id ? updated : item)
        : current.bookings.filter(item => item.id !== booking.id) }));
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <article>
      <Link className="back-link" to="/catalog">К списку комнат</Link>
      <div className="detail-panel">
        <div className="page-heading">
          <h1>{room.name}</h1>
          <button type="button" className="button button-secondary" disabled={busy || editing || !!bookingEditor}
            onClick={reload}>Обновить</button>
        </div>
        <dl className="facts">
          <div><dt>Номер комнаты</dt><dd>{room.roomNumber}</dd></div>
          <div><dt>Расположение</dt><dd>{room.location}</dd></div>
          <div><dt>Этаж</dt><dd>{room.floor}</dd></div>
          <div><dt>Вместимость</dt><dd>{room.capacity} человек</dd></div>
          <div><dt>Версия записи</dt><dd>{room.revision}</dd></div>
        </dl>
        {room.description && <section className="detail-description"><h2>Описание</h2><p>{room.description}</p></section>}
        {canManageRooms && (
          <div className="form-actions room-actions">
            <button type="button" className="button" disabled={editing || busy} onClick={() => setEditing(true)}>Редактировать</button>
            <a className="button button-secondary" href={__BOOKING_BACKEND__ + '/archive?roomId=' + room.id}>История изменений</a>
            <button type="button" className="button button-danger" disabled={editing || busy} onClick={removeRoom}>Удалить комнату</button>
          </div>
        )}
        {canManageRooms && editing && <RoomForm room={room} onSave={saveRoom} onCancel={() => setEditing(false)} />}
      </div>
      <section className="booking-section">
        <div className="page-heading">
          <h2>Бронирования комнаты</h2>
          {canManageRooms && <button type="button" className="button" disabled={!!bookingEditor || busy}
            onClick={() => setBookingEditor({ booking: null })}>Добавить бронирование</button>}
        </div>
        {bookings.length === 0 ? <p>У комнаты пока нет бронирований.</p> : (
          <div className="table-wrap">
            <table className="resource-table booking-table">
              <thead><tr><th>Пользователь</th><th>Начало</th><th>Окончание</th><th>Статус</th>{canManageRooms && <th>Действия</th>}</tr></thead>
              <tbody>
                {bookings.map(booking => (
                  <tr key={booking.id}>
                    <td>{users.find(user => user.id === booking.userId)?.name || 'ID ' + booking.userId}</td>
                    <td>{formatDateTime(booking.startsAt)}</td><td>{formatDateTime(booking.endsAt)}</td>
                    <td>{booking.status === 'active' ? 'Активно' : 'Отменено'}</td>
                    {canManageRooms && (
                      <td><div className="booking-actions">
                        <button className="text-button" type="button" disabled={busy || !!bookingEditor}
                          onClick={() => setBookingEditor({ booking })}>Изменить</button>
                        {booking.status === 'active' && <button className="text-button" type="button" disabled={busy || !!bookingEditor}
                          onClick={() => changeBooking(booking, true)}>Отменить</button>}
                        <button className="text-button danger-text" type="button" disabled={busy || !!bookingEditor}
                          onClick={() => changeBooking(booking, false)}>Удалить</button>
                      </div></td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {canManageRooms && bookingEditor && (
          <BookingForm key={bookingEditor.booking?.id ?? 'new'} booking={bookingEditor.booking} roomId={room.id}
            users={users} onSave={saveBooking} onCancel={() => setBookingEditor(null)} />
        )}
      </section>
      {error && <ErrorDialog title="Операция не выполнена" error={error} onClose={() => setError(null)} />}
    </article>
  );
}
