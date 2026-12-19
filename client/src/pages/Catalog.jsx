import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { getJson } from '../api';
import { useAuth } from '../auth';

const sorts = [
  ['name', 'По названию'],
  ['roomNumber', 'По номеру'],
  ['location', 'По расположению'],
  ['floor', 'По этажу'],
  ['capacity', 'По вместимости']
];

export default function Catalog() {
  const [params, setParams] = useSearchParams();
  const { canManageRooms } = useAuth();
  const sort = sorts.some(([value]) => value === params.get('sort')) ? params.get('sort') : 'name';
  const order = params.get('order') === 'desc' ? 'desc' : 'asc';
  const requestedPage = Number(params.get('page'));
  const page = Number.isInteger(requestedPage) && requestedPage >= 1 && requestedPage <= 10000 ? requestedPage : 1;
  const query = (params.get('q') || '').slice(0, 200).trim();
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let active = true;
    setResult(null);
    setError(null);
    const request = new URLSearchParams({ sort, order, page: String(page), limit: '10' });
    if (query) request.set('q', query);
    getJson('/api/rooms?' + request).then(data => {
      if (active) setResult(data);
    }).catch(err => {
      if (active) setError(err);
    });
    return () => { active = false; };
  }, [sort, order, page, query]);

  function changeParams(values) {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(values)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    setParams(next);
  }

  const totalPages = result ? Math.max(1, Math.ceil(result.meta.total / result.meta.limit)) : 1;

  return (
    <>
      <div className="page-heading">
        <h1>Переговорные комнаты</h1>
        {canManageRooms && <Link className="button" to="/add">Добавить комнату</Link>}
      </div>
      <div className="catalog-controls">
        <label>
          Поиск
          <input type="search" value={params.get('q') || ''} maxLength={200} placeholder="Название, номер, корпус"
            onChange={event => changeParams({ q: event.target.value, page: null })} />
        </label>
        <label>
          Сортировка
          <select value={sort} onChange={event => changeParams({ sort: event.target.value, page: null })}>
            {sorts.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
          </select>
        </label>
        <label>
          Порядок
          <select value={order} onChange={event => changeParams({ order: event.target.value, page: null })}>
            <option value="asc">По возрастанию</option>
            <option value="desc">По убыванию</option>
          </select>
        </label>
      </div>
      {error && <p className="form-warning" role="alert">Каталог недоступен. {error.message}</p>}
      {!result && !error && <p role="status">Загрузка каталога…</p>}
      {result && (
        <>
          <div className="table-wrap">
            <table className="resource-table">
              <colgroup>
                <col className="column-number" /><col className="column-name" />
                <col className="column-location" /><col className="column-floor" />
                <col className="column-capacity" /><col className="column-action" />
              </colgroup>
              <thead>
                <tr><th>Номер</th><th>Название</th><th>Расположение</th><th>Этаж</th><th>Вместимость</th><th>Действие</th></tr>
              </thead>
              <tbody>
                {result.data.map(room => (
                  <tr key={room.id}>
                    <td>{room.roomNumber}</td>
                    <td><Link to={String(room.id)}>{room.name}</Link></td>
                    <td>{room.location}</td><td>{room.floor}</td><td>{room.capacity} человек</td>
                    <td><Link to={String(room.id)}>Открыть</Link></td>
                  </tr>
                ))}
                {result.data.length === 0 && <tr><td colSpan={6}>Комнаты не найдены.</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="pagination">
            <span>Всего комнат: {result.meta.total}</span>
            <button type="button" className="button button-secondary" disabled={page === 1}
              onClick={() => changeParams({ page: page - 1 })}>Назад</button>
            <span>Страница {page} из {totalPages}</span>
            <button type="button" className="button button-secondary" disabled={page >= totalPages}
              onClick={() => changeParams({ page: page + 1 })}>Далее</button>
          </div>
        </>
      )}
    </>
  );
}
