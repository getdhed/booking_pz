import { Link, Outlet, useLocation } from 'react-router-dom';

export default function CatalogLayout() {
  const { pathname } = useLocation();
  return (
    <section>
      <div className="breadcrumbs">
        <Link to="/">Главная</Link>
        <span aria-hidden="true"> / </span>
        {pathname === '/catalog' ? 'Каталог' : <Link to="/catalog">Каталог</Link>}
      </div>
      <Outlet />
    </section>
  );
}
