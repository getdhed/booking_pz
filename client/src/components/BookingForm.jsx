import { useState } from 'react';
import ErrorDialog from './ErrorDialog';

export function formatDateTime(value) {
  return new Date(value).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' });
}

function localDateTime(value) {
  if (!value) return '';
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 19);
}

export default function BookingForm({ booking, roomId, users, onSave, onCancel }) {
  const [userId, setUserId] = useState(String(booking?.userId ?? users[0]?.id ?? ''));
  const [startsAt, setStartsAt] = useState(localDateTime(booking?.startsAt));
  const [endsAt, setEndsAt] = useState(localDateTime(booking?.endsAt));
  const [status, setStatus] = useState(booking?.status ?? 'active');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  function utc(value, original) {
    const date = new Date(value);
    return original && date.getTime() === new Date(localDateTime(original)).getTime() ? original : date.toISOString();
  }

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const values = { roomId, userId: Number(userId), startsAt: utc(startsAt, booking?.startsAt),
        endsAt: utc(endsAt, booking?.endsAt), status };
      await onSave(values);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="form-panel booking-form" onSubmit={submit}>
      <h2>{booking ? 'Редактировать бронирование' : 'Новое бронирование'}</h2>
      <div className="form-grid">
        <div className="field">
          <label htmlFor="booking-user">Пользователь *</label>
          <select id="booking-user" value={userId} onChange={event => setUserId(event.target.value)} required>
            {users.length === 0 && <option value="">Нет пользователей</option>}
            {users.map(user => <option key={user.id} value={user.id}>{user.name}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="booking-status">Статус</label>
          <select id="booking-status" value={status} onChange={event => setStatus(event.target.value)}>
            <option value="active">Активно</option>
            <option value="cancelled">Отменено</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="booking-start">Начало *</label>
          <input id="booking-start" type="datetime-local" step="1" required value={startsAt}
            onChange={event => setStartsAt(event.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="booking-end">Окончание *</label>
          <input id="booking-end" type="datetime-local" step="1" required value={endsAt}
            onChange={event => setEndsAt(event.target.value)} />
        </div>
      </div>
      <div className="form-actions">
        <button type="submit" className="button" disabled={busy || users.length === 0}>Сохранить</button>
        <button type="button" className="button button-secondary" disabled={busy} onClick={onCancel}>Отмена</button>
      </div>
      {error && <ErrorDialog title="Бронирование не сохранено" error={error} onClose={() => setError(null)} />}
    </form>
  );
}
