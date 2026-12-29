import { createContext, useContext, useEffect, useState } from 'react';
import { getJson, postJson, sendJson } from './api';

const AuthContext = createContext(null);

export const MAX_EMAIL_LENGTH = 254;
export const MAX_PASSWORD_LENGTH = 80;

export function AuthProvider({ children }) {
  const [session, setSession] = useState({ user: null, loginOptions: [], loading: true, error: null });

  async function refresh() {
    setSession(current => ({ ...current, loading: true, error: null }));
    try {
      const { user, loginOptions } = await getJson('/api/session');
      setSession({ user, loginOptions, loading: false, error: null });
    } catch (error) {
      setSession(current => ({ ...current, user: null, loading: false, error }));
    }
  }

  useEffect(() => {
    refresh();
  }, []);

  async function loginRole(role, token) {
    const { user } = await postJson('/api/session', { role, token });
    setSession(current => ({ ...current, user, error: null }));
    return user;
  }

  async function login(email, password) {
    const { user } = await postJson('/api/auth/login', { email, password });
    setSession(current => ({ ...current, user, error: null }));
    return user;
  }

  async function register(email, password) {
    return postJson('/api/auth/register', { email, password });
  }

  async function logout() {
    await sendJson('DELETE', '/api/session');
    setSession(current => ({ ...current, user: null }));
  }

  const canManageRooms = ['admin', 'superadmin'].includes(session.user?.role);
  return (
    <AuthContext.Provider value={{
      ...session, isAuth: Boolean(session.user), canManageRooms, login, loginRole, register, logout, refresh
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
