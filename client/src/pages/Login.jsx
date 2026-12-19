import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';
import ErrorDialog from '../components/ErrorDialog';

export default function Login() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, loginOptions, loading, error: sessionError, login, refresh } = useAuth();
  const [tokens, setTokens] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const from = location.state?.from;
  const destination = typeof from === 'string' && from.startsWith('/') && !from.startsWith('//') ? from : '/dashboard';

  async function enterAs(event, role) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      await login(role, tokens[role] || '');
      // Программная навигация после успешной имитации входа.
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
            <p className="login-intro">Выберите роль для учебного входа в систему.</p>
            <div className="login-roles">
              {loginOptions.map(option => (
                <form key={option.role} className="login-role" onSubmit={event => enterAs(event, option.role)}>
                  {option.requiresToken && (
                    <>
                      <label htmlFor={'token-' + option.role}>Токен для роли «{option.name}»</label>
                      <input id={'token-' + option.role} type="password" autoComplete="current-password" required
                        value={tokens[option.role] || ''}
                        onChange={event => setTokens(current => ({ ...current, [option.role]: event.target.value }))} />
                    </>
                  )}
                  <button type="submit" className="button button-secondary" disabled={busy}>{option.name}</button>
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
