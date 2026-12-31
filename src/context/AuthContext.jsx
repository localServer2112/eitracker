import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { clearSession, loadSession, registerClient, resolveRole, saveSession, signIn } from '../lib/auth';

const AuthContext = createContext(null);

// eslint-disable-next-line react/prop-types -- codebase does not use PropTypes
export function AuthProvider({ children }) {
  const [session, setSession] = useState(() => loadSession());
  const [notice, setNotice] = useState(null);
  // Token whose role was resolved by a sign-in this page load: no need to re-check it.
  const freshToken = useRef(null);

  const apply = useCallback((next) => {
    saveSession(next);
    setSession(next);
  }, []);

  const finish = useCallback(
    (result) => {
      if (result.ok) {
        freshToken.current = result.session.freezerToken;
        apply(result.session);
        setNotice(result.notice);
      }
      return result;
    },
    [apply]
  );

  const login = useCallback((creds) => signIn(creds).then(finish), [finish]);
  const register = useCallback((creds) => registerClient(creds).then(finish), [finish]);

  const logout = useCallback(() => {
    clearSession();
    setSession(null);
    setNotice(null);
  }, []);

  // The freezer API rejected our token. A client has nothing else, so sign
  // out; an admin keeps the van session and loses only freezer access.
  const freezerUnauthorized = useCallback(() => {
    setSession((prev) => {
      if (!prev) return prev;
      if (prev.role === 'client' || !prev.vanToken) {
        clearSession();
        return null;
      }
      const next = { ...prev, freezerToken: null };
      saveSession(next);
      return next;
    });
    setNotice('Freezer session expired — sign in again');
  }, []);

  // Re-check the role on load: a stored role is only a first-paint cache.
  const storedFreezerToken = session?.freezerToken;
  useEffect(() => {
    if (!storedFreezerToken || freshToken.current === storedFreezerToken) return;
    const controller = new AbortController();
    resolveRole(storedFreezerToken, null, { signal: controller.signal, fallback: null })
      .then((role) => {
        if (!role) return;
        setSession((prev) => {
          if (!prev || prev.freezerToken !== storedFreezerToken || prev.role === role) return prev;
          // Never downgrade a van-authenticated admin on a failed probe.
          if (role === 'client' && prev.vanToken) return prev;
          const next = { ...prev, role };
          saveSession(next);
          return next;
        });
      })
      .catch((err) => {
        if (err?.kind === 'unauthorized') freezerUnauthorized();
      });
    return () => controller.abort();
  }, [storedFreezerToken, freezerUnauthorized]);

  const value = useMemo(
    () => ({ session, role: session?.role ?? null, notice, login, register, logout, freezerUnauthorized }),
    [session, notice, login, register, logout, freezerUnauthorized]
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
