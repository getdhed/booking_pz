import { Route, Routes } from 'react-router-dom';
import Layout from './components/Layout';
import CatalogLayout from './components/CatalogLayout';
import PrivateRoute from './components/PrivateRoute';
import Home from './pages/Home';
import Catalog from './pages/Catalog';
import Room from './pages/Room';
import About from './pages/About';
import Login from './pages/Login';
import Register from './pages/Register';
import Dashboard from './pages/Dashboard';
import Add from './pages/Add';
import NotFound from './pages/NotFound';

export default function App() {
  return (
    <Routes>
      {/* Layout задаёт общее меню и отображает страницы через Outlet. */}
      <Route path="/" element={<Layout />}>
        <Route index element={<Home />} />
        {/* Каталог содержит вложенный список и динамическую карточку. */}
        <Route path="catalog" element={<CatalogLayout />}>
          <Route index element={<Catalog />} />
          <Route path=":id" element={<Room />} />
        </Route>
        <Route path="about" element={<About />} />
        <Route path="login" element={<Login />} />
        <Route path="register" element={<Register />} />
        {/* В кабинет допускается любой вошедший пользователь. */}
        <Route path="dashboard" element={<PrivateRoute><Dashboard /></PrivateRoute>} />
        <Route path="add" element={<PrivateRoute roles={['admin', 'superadmin']}><Add /></PrivateRoute>} />
        <Route path="404" element={<NotFound />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
