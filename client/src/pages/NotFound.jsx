import { Link, useLocation } from 'react-router-dom';

export default function NotFound() {
  const { state, pathname } = useLocation();
  return (
    <section className="error-panel">
      <p className="error-code">Код 404</p>
      <h1>{state?.roomId ? 'Комната не найдена' : 'Страница не найдена'}</h1>
      <p>{state?.roomId
        ? 'В каталоге нет комнаты с идентификатором ' + state.roomId + '.'
        : 'Адрес ' + pathname + ' не существует.'}</p>
      <div className="hero-actions">
        <Link className="button" to="/">На главную</Link>
        <Link className="button button-secondary" to="/catalog">В каталог</Link>
      </div>
    </section>
  );
}
