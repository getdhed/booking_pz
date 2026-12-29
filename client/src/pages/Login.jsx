import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { MAX_EMAIL_LENGTH, MAX_PASSWORD_LENGTH, useAuth } from '../auth';
import ErrorDialog from '../components/ErrorDialog';

const MAX_ROLE_TOKEN_LENGTH = 1024;

export default function Login() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, loginOptions, loading, error: sessionError, login, loginRole, refresh } = useAuth();
  const [email, setEmail] = useState(() => (location.state?.email || '').slice(0, MAX_EMAIL_LENGTH));
  const [password, setPassword] = useState('');
  const [tokens, setTokens] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const from = location.state?.from;
  const destination = typeof from === 'string' && from.startsWith('/') && !from.startsWith('//') ? from : '/dashboard';

  async function authenticate(event, performLogin) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      await performLogin();
      // Программная навигация после успешного входа.
      navigate(destination, { replace: true });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  if (user && !busy) return <Navigate to={destination} replace />;
  return (
    <section className="auth-page">
      <div className="page-heading"><h1>Вход в систему</h1></div>
      <div className="form-panel auth-panel">
        {from && <p className="form-warning">Код 401. Для доступа к запрошенной странице необходимо войти.</p>}
        {loading && <p role="status">Проверка сессии…</p>}
        {sessionError && (
          <div role="alert">
            <p>Сервер входа недоступен. {sessionError.message}</p>
            <button className="button button-secondary" type="button" onClick={refresh}>Повторить запрос</button>
          </div>
        )}
        {!loading && !sessionError && (
          <>
            {location.state?.registered && <p className="success-message" role="status">Регистрация прошла успешно. Теперь войдите в систему.</p>}
            <form className="credentials-form" onSubmit={event => authenticate(event, () => login(email, password))}>
              <div className="field">
                <label htmlFor="login-email">Почта</label>
                <input id="login-email" type="email" autoComplete="username" required maxLength={MAX_EMAIL_LENGTH}
                  value={email} onChange={event => setEmail(event.target.value.slice(0, MAX_EMAIL_LENGTH))} />
              </div>
              <div className="field">
                <label htmlFor="login-password">Пароль</label>
                <input id="login-password" type="password" autoComplete="current-password" required maxLength={MAX_PASSWORD_LENGTH}
                  value={password} onChange={event => setPassword(event.target.value.slice(0, MAX_PASSWORD_LENGTH))} />
              </div>
              <button type="submit" className="button" disabled={busy}>Войти</button>
            </form>
            <p>Нет аккаунта? <Link to="/register" state={{ from }}>Зарегистрироваться</Link></p>
            <hr className="auth-divider" />
            <p className="login-intro">Учебный вход для администраторов</p>
            <div className="login-roles">
              {loginOptions.map(option => (
                <form key={option.role} className="login-role" onSubmit={event => authenticate(event, () => loginRole(option.role, tokens[option.role] || ''))}>
                  {option.requiresToken && (
                    <>
                      <label htmlFor={'token-' + option.role}>Токен для роли «{option.name}»</label>
                      <input id={'token-' + option.role} type="password" autoComplete="current-password" required
                        maxLength={MAX_ROLE_TOKEN_LENGTH}
                        value={tokens[option.role] || ''}
                        onChange={event => setTokens(current => ({
                          ...current, [option.role]: event.target.value.slice(0, MAX_ROLE_TOKEN_LENGTH)
                        }))} />
                    </>
                  )}
                  <button type="submit" className="button button-secondary" disabled={busy}>Войти как {option.name.toLowerCase()}</button>
                </form>
              ))}
            </div>
          </>
        )}
        <p><Link to="/catalog">Вернуться в каталог</Link></p>
      </div>
      {error && <ErrorDialog title="Вход не выполнен" error={error} onClose={() => setError(null)} />}
    </section>
  );
}
