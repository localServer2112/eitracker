import { describe, it, expect, beforeAll, afterEach, afterAll, beforeEach } from 'vitest';
import { setupServer } from 'msw/node';
import { http, HttpResponse } from 'msw';
import { signIn, registerClient, resolveRole, loadSession, saveSession, clearSession } from './auth';

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());
beforeEach(() => localStorage.clear());

const freezerOk = (body = { token: 'freezer-token' }) => http.post('*/freezer-api/v1/auth/token/', () => HttpResponse.json(body));
const probe = (status) => http.get('*/freezer-data/export/', () => new HttpResponse(status === 200 ? 'id\n' : null, { status }));
const vanOk = () => http.post('*/api/v1/auth/login/', () => HttpResponse.json({ token: 'van-token' }));
const vanStatus = (status) => http.post('*/api/v1/auth/login/', () => new HttpResponse(null, { status }));
const creds = { username: 'user@example.com', password: 'password123' };

describe('signIn', () => {
  it('signs a client in with the freezer token only and never calls the van API', async () => {
    server.use(freezerOk(), probe(403)); // a van request would fail the test (onUnhandledRequest: error)
    const out = await signIn(creds);
    expect(out).toMatchObject({ ok: true, session: { role: 'client', freezerToken: 'freezer-token', vanToken: null, email: 'user@example.com' } });
  });

  it('signs an admin in and also fetches the van token', async () => {
    server.use(freezerOk(), probe(200), vanOk());
    const out = await signIn(creds);
    expect(out.session).toMatchObject({ role: 'admin', freezerToken: 'freezer-token', vanToken: 'van-token' });
  });

  it('trusts is_staff in the login response and skips the role probe', async () => {
    server.use(freezerOk({ token: 'freezer-token', is_staff: true }), vanOk());
    expect((await signIn(creds)).session.role).toBe('admin');
    server.use(freezerOk({ token: 'freezer-token', is_staff: false }));
    expect((await signIn(creds)).session.role).toBe('client');
  });

  it('keeps an admin signed in when the van login fails', async () => {
    server.use(freezerOk(), probe(200), vanStatus(401));
    const out = await signIn(creds);
    expect(out.session).toMatchObject({ role: 'admin', vanToken: null });
  });

  it('accepts a van-only (legacy) admin whose username is not an email, without freezer access', async () => {
    server.use(vanOk());
    const out = await signIn({ username: 'admin', password: 'x' });
    expect(out).toMatchObject({ ok: true, session: { role: 'admin', freezerToken: null, vanToken: 'van-token' } });
    expect(out.notice).toMatch(/unavailable/i);
  });

  it('explains a non-email username when the van API also rejects it', async () => {
    server.use(vanStatus(401));
    expect(await signIn({ username: 'joe', password: 'password123' })).toEqual({
      ok: false,
      error: 'Enter the email address you registered with',
    });
  });

  it('reports bad credentials, server errors and outages with fixed messages', async () => {
    server.use(http.post('*/freezer-api/v1/auth/token/', () => HttpResponse.json({ non_field_errors: ['x'] }, { status: 400 })), vanStatus(401));
    expect((await signIn(creds)).error).toBe('Invalid email or password');

    server.use(http.post('*/freezer-api/v1/auth/token/', () => new HttpResponse('<html>Traceback DEBUG</html>', { status: 500 })), vanStatus(401));
    expect((await signIn(creds)).error).toBe('Server error — try again later');

    server.use(http.post('*/freezer-api/v1/auth/token/', () => HttpResponse.error()), http.post('*/api/v1/auth/login/', () => HttpResponse.error()));
    expect((await signIn(creds)).error).toBe('Cannot reach the server. Please try again.');
  });
});

describe('resolveRole', () => {
  it('maps 200/403 to admin/client, throws on 401, and falls back when unsure', async () => {
    server.use(probe(200));
    expect(await resolveRole('t')).toBe('admin');
    server.use(probe(403));
    expect(await resolveRole('t')).toBe('client');
    server.use(probe(401));
    await expect(resolveRole('t')).rejects.toMatchObject({ kind: 'unauthorized' });
    server.use(probe(500));
    expect(await resolveRole('t')).toBe('client');
    expect(await resolveRole('t', null, { fallback: null })).toBeNull();
  });
});

describe('registerClient', () => {
  const registerOk = () => http.post('*/freezer-api/v1/auth/register/', () => HttpResponse.json({}, { status: 201 }));

  it('registers then signs in as a client', async () => {
    server.use(registerOk(), freezerOk(), probe(403));
    const out = await registerClient({ email: 'new@example.com', password: 'password123' });
    expect(out.session).toMatchObject({ role: 'client', freezerToken: 'freezer-token' });
  });

  it('validates locally without calling the API', async () => {
    expect((await registerClient({ email: 'nope', password: 'password123' })).error).toMatch(/email/i);
    expect((await registerClient({ email: 'a@b.co', password: '123' })).error).toMatch(/at least 6/);
  });

  it('maps duplicate-email and server errors to fixed messages', async () => {
    server.use(http.post('*/freezer-api/v1/auth/register/', () => HttpResponse.json({ email: ['user with this email already exists.'] }, { status: 400 })));
    expect((await registerClient({ email: 'a@b.co', password: 'password123' })).error).toBe('An account with this email already exists');
    server.use(http.post('*/freezer-api/v1/auth/register/', () => new HttpResponse('<html>', { status: 500 })));
    expect((await registerClient({ email: 'a@b.co', password: 'password123' })).error).toBe('Server error — try again later');
  });
});

describe('session storage', () => {
  it('round-trips and clears', () => {
    saveSession({ role: 'client', freezerToken: 'f', vanToken: null, email: 'a@b.co' });
    expect(loadSession()).toEqual({ role: 'client', freezerToken: 'f', vanToken: null, email: 'a@b.co' });
    clearSession();
    expect(loadSession()).toBeNull();
  });

  it('treats a legacy van-only session as admin', () => {
    localStorage.setItem('auth_token', 'van');
    expect(loadSession()).toMatchObject({ role: 'admin', vanToken: 'van', freezerToken: null });
  });
});
