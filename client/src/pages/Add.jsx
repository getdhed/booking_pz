import { Link, useNavigate } from 'react-router-dom';
import { postJson } from '../api';
import RoomForm from '../components/RoomForm';

export default function Add() {
  const navigate = useNavigate();

  async function save(values) {
    const created = await postJson('/api/rooms', values);
    navigate('/catalog/' + created.id, { replace: true });
  }

  return (
    <section>
      <Link to="/catalog" className="back-link">К списку комнат</Link>
      <div className="page-heading"><h1>Добавить комнату</h1></div>
      <RoomForm onSave={save} onCancel={() => navigate('/catalog')} />
    </section>
  );
}
