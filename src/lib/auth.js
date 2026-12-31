import { FREEZER_API_BASE, ENDPOINTS } from './freezerApi';

const VAN_API_BASE = import.meta.env.VITE_API_BASE || '/api/v1';

export const STORAGE_KEYS = {
  freezerToken: 'freezer_auth_token',
  vanToken: 'auth_token',
  role: 'user_role',
  email: 'user_email',
};

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
export const MIN_PASSWORD = 6;

// The freezer API validates username as an email and password >= 6 chars
// even on login; skip a guaranteed-400 request and explain instead.
export function freezerCredentialIssue(username, password) {
  if (!EMAIL_RE.test(username)) return 'Enter the email address you registered with';
  if (password.length < MIN_PASSWORD) return `Password must be at least ${MIN_PASSWORD} characters`;
  return null;
}

// Fixed messages only: backend bodies can be debug pages with internals.
async function describeFailure(res, fallback) {
  if (res.status === 429) return 'Too many attempts — try again later';
  if (res.status >= 500) return 'Server error — try again later';
  if (res.status === 400) {
    const body = await res.json().catch(() => null);
    if (body?.username || body?.email) return 'Enter a valid email address';
    if (body?.password) return `Password must be at least ${MIN_PASSWORD} characters`;
  }
  return fallback;
}

const postJson = (url, body, signal) =>
  fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });

// Role comes from the server. Preferred: the login response carries `is_staff`
// (or `role`). Stopgap until the backend does that: the CSV export endpoint is
// staff-only, so a 200 means staff and a 403 means client. Unknown => client
// (least privilege) at login; a re-check passes `fallback: null` so a network
// blip never changes a stored role. The UI only hides things; the backend enforces access.
export async function resolveRole(freezerToken, loginBody = null, { signal, fallback = 'client' } = {}) {
  if (typeof loginBody?.is_staff === 'boolean') return loginBody.is_staff ? 'admin' : 'client';
  if (loginBody?.role === 'admin' || loginBody?.role === 'staff') return 'admin';
  if (loginBody?.role === 'client') return 'client';

  try {
    const res = await fetch(`${FREEZER_API_BASE}${ENDPOINTS.export}?date=1970-01-01`, {
      headers: { Authorization: `Token ${freezerToken}`, Accept: 'text/csv' },
      signal,
    });
    if (res.status === 401) {
      const err = new Error('unauthorized');
      err.kind = 'unauthorized';
      throw err;
    }
    if (res.status === 200) return 'admin';
    if (res.status === 403) return 'client';
    return fallback; // 5xx etc.: cannot tell
  } catch (err) {
    if (err.kind === 'unauthorized') throw err;
    return fallback;
  }
}

async function vanLogin(username, password) {
  try {
    const res = await postJson(`${VAN_API_BASE}/auth/login/`, { username, password });
    if (!res.ok) return { status: res.status >= 500 ? 'error' : 'rejected' };
    const data = await res.json().catch(() => null);
    const token = data?.token || data?.key || null;
    return token ? { status: 'ok', token } : { status: 'error' };
  } catch {
    return { status: 'unreachable' };
  }
}

// Freezer-first sign-in. Clients exist only on the freezer backend; admins
// additionally get a van token for the Vans section. A van-only account (an
// older admin without a freezer account) still gets in, as admin, without
// freezer access.
export async function signIn({ username, password }) {
  const login = username.trim();
  const issue = freezerCredentialIssue(login, password);

  let freezerToken = null;
  let freezerBody = null;
  let freezerFailure = issue;
  let freezerReachable = true;

  if (!issue) {
    try {
      const res = await postJson(`${FREEZER_API_BASE}${ENDPOINTS.token}`, { username: login, password });
      if (res.ok) {
        freezerBody = await res.json().catch(() => null);
        freezerToken = freezerBody?.token || freezerBody?.key || null;
        if (!freezerToken) freezerFailure = 'Sign-in returned no token';
      } else {
        freezerFailure = await describeFailure(res, 'Invalid email or password');
      }
    } catch {
      freezerReachable = false;
      freezerFailure = 'Cannot reach the server. Please try again.';
    }
  }

  if (freezerToken) {
    const role = await resolveRole(freezerToken, freezerBody);
    let vanToken = null;
    if (role === 'admin') {
      const van = await vanLogin(login, password);
      vanToken = van.status === 'ok' ? van.token : null;
    }
    return { ok: true, session: { role, freezerToken, vanToken, email: login }, notice: null };
  }

  const van = await vanLogin(username, password);
  if (van.status === 'ok') {
    return {
      ok: true,
      session: { role: 'admin', freezerToken: null, vanToken: van.token, email: login },
      notice: 'Freezer data is unavailable for this account',
    };
  }

  let error = freezerFailure;
  if (van.status === 'unreachable' && !freezerReachable) error = 'Cannot reach the server. Please try again.';
  else if (van.status === 'error' && !error) error = 'Server error — try again later';
  return { ok: false, error: error || 'Invalid email or password' };
}

export async function registerClient({ email, password }) {
  const login = email.trim();
  const issue = freezerCredentialIssue(login, password);
  if (issue) return { ok: false, error: issue };

  try {
    const res = await postJson(`${FREEZER_API_BASE}/auth/register/`, { email: login, password });
    if (!res.ok) {
      const body = res.status === 400 ? await res.clone().json().catch(() => null) : null;
      const emailMsg = JSON.stringify(body?.email ?? '').toLowerCase();
      if (emailMsg.includes('exist') || emailMsg.includes('already')) {
        return { ok: false, error: 'An account with this email already exists' };
      }
      return { ok: false, error: await describeFailure(res, 'Could not create the account') };
    }
  } catch {
    return { ok: false, error: 'Cannot reach the server. Please try again.' };
  }

  // Registration does not log you in; sign in with the same credentials.
  return signIn({ username: login, password });
}

export function loadSession() {
  try {
    const freezerToken = localStorage.getItem(STORAGE_KEYS.freezerToken) || null;
    const vanToken = localStorage.getItem(STORAGE_KEYS.vanToken) || null;
    if (!freezerToken && !vanToken) return null;
    const stored = localStorage.getItem(STORAGE_KEYS.role);
    // Sessions from before roles existed: a van token meant admin.
    const role = stored === 'admin' || stored === 'client' ? stored : vanToken ? 'admin' : 'client';
    return { role, freezerToken, vanToken, email: localStorage.getItem(STORAGE_KEYS.email) || null };
  } catch {
    return null;
  }
}

export function saveSession(session) {
  try {
    const set = (key, value) => (value ? localStorage.setItem(key, value) : localStorage.removeItem(key));
    set(STORAGE_KEYS.freezerToken, session?.freezerToken);
    set(STORAGE_KEYS.vanToken, session?.vanToken);
    set(STORAGE_KEYS.role, session?.role);
    set(STORAGE_KEYS.email, session?.email);
  } catch {
    /* storage unavailable: session lives in memory only */
  }
}

export const clearSession = () => saveSession(null);

export const homePathFor = (role) => (role === 'admin' ? '/admin' : '/freezers');
