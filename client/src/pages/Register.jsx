import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { MAX_EMAIL_LENGTH, MAX_PASSWORD_LENGTH, useAuth } from '../auth';
import ErrorDialog from '../components/ErrorDialog';

export default function Register() {
  const { register, user, loading } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = location.state?.from;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const result = await register(email, password);
      navigate('/login', { replace: true, state: { email: result.user.email, from, registered: true } });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  if (user) return <Navigate to="/dashboard" replace />;
  return (
    <section className="auth-page">
      <div className="page-heading"><h1>Регистрация</h1></div>
      <div className="form-panel auth-panel">
        <form className="credentials-form" onSubmit={submit}>
          <div className="field">
            <label htmlFor="register-email">Почта</label>
            <input id="register-email" type="email" autoComplete="username" required maxLength={MAX_EMAIL_LENGTH}
              value={email} onChange={event => setEmail(event.target.value.slice(0, MAX_EMAIL_LENGTH))} />
          </div>
          <div className="field">
            <label htmlFor="register-password">Пароль</label>
            <input id="register-password" type="password" autoComplete="new-password" required minLength={8} maxLength={MAX_PASSWORD_LENGTH}
              value={password} onChange={event => setPassword(event.target.value.slice(0, MAX_PASSWORD_LENGTH))} />
            <small>От 8 до {MAX_PASSWORD_LENGTH} символов, хотя бы одна буква и одна цифра.</small>
          </div>
          <button className="button" type="submit" disabled={busy || loading}>Зарегистрироваться</button>
        </form>
        <p>Уже есть аккаунт? <Link to="/login" state={{ from }}>Войти</Link></p>
      </div>
      {error && <ErrorDialog title="Регистрация не выполнена" error={error} onClose={() => setError(null)} />}
    </section>
  );
}
