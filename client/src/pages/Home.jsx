import { Link } from 'react-router-dom';

export default function Home() {
  return (
    <section className="hero">
      <h1>Бронирование переговорных комнат</h1>
      <p className="lead">
        Найдите подходящую комнату для встречи, проверьте её вместимость и расположение,
        просмотрите расписание бронирований.
      </p>
      <div className="hero-actions">
        <Link className="button" to="/catalog">Открыть каталог</Link>
        <Link className="button button-secondary" to="/about">О проекте</Link>
      </div>
    </section>
  );
}
