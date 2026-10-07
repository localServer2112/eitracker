import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeAll, afterEach, afterAll } from 'vitest';
import { setupServer } from 'msw/node';
import { http, HttpResponse } from 'msw';
import Login from './Login';

const server = setupServer();

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

async function fillAndSubmit({ username = 'admin@example.com', password = 'password123' } = {}) {
  fireEvent.change(screen.getByPlaceholderText('Username'), {
    target: { value: username },
  });
  fireEvent.change(screen.getByPlaceholderText('Password'), {
    target: { value: password },
  });
  fireEvent.click(screen.getByRole('button', { name: /sign in/i }));
}

describe('Login', () => {
  it('calls onLogin with both tokens when both APIs succeed', async () => {
    server.use(
      http.post('*/auth/login/', () => HttpResponse.json({ token: 'vehicle-token' })),
      http.post('*/auth/token/', () => HttpResponse.json({ token: 'freezer-token' }))
    );

    const onLogin = vi.fn();
    render(<Login onLogin={onLogin} />);

    await fillAndSubmit();

    await waitFor(() => {
      expect(onLogin).toHaveBeenCalledWith('vehicle-token', 'freezer-token', null);
    });
  });

  it('still logs in with a null freezer token and an error reason when the freezer API has a network-level failure', async () => {
    server.use(
      http.post('*/auth/login/', () => HttpResponse.json({ token: 'vehicle-token' })),
      http.post('*/auth/token/', () => HttpResponse.error())
    );

    const onLogin = vi.fn();
    render(<Login onLogin={onLogin} />);

    await fillAndSubmit();

    await waitFor(() => {
      expect(onLogin).toHaveBeenCalledWith('vehicle-token', null, 'Cannot reach the freezer server');
    });
  });

  it('logs in with vehicle token and a credentials error reason when the freezer API rejects the login', async () => {
    server.use(
      http.post('*/auth/login/', () => HttpResponse.json({ token: 'vehicle-token' })),
      http.post('*/auth/token/', () => new HttpResponse(null, { status: 400 }))
    );

    const onLogin = vi.fn();
    render(<Login onLogin={onLogin} />);

    await fillAndSubmit();

    await waitFor(() => {
      expect(onLogin).toHaveBeenCalledWith(
        'vehicle-token',
        null,
        'Freezer login failed — check your credentials'
      );
    });
  });

  it('shows an "Invalid credentials" error and does not call onLogin when the vehicle API returns 401', async () => {
    server.use(
      http.post('*/auth/login/', () => new HttpResponse(null, { status: 401 })),
      http.post('*/auth/token/', () => HttpResponse.json({ token: 'freezer-token' }))
    );

    const onLogin = vi.fn();
    render(<Login onLogin={onLogin} />);

    await fillAndSubmit();

    await waitFor(() => {
      expect(screen.getByText('Invalid credentials')).toBeInTheDocument();
    });
    expect(onLogin).not.toHaveBeenCalled();
  });

  it('skips the freezer request and explains when the username is not an email', async () => {
    // onUnhandledRequest: 'error' fails the test if /auth/token/ is called.
    server.use(http.post('*/auth/login/', () => HttpResponse.json({ token: 'vehicle-token' })));

    const onLogin = vi.fn();
    render(<Login onLogin={onLogin} />);

    await fillAndSubmit({ username: 'admin' });

    await waitFor(() => {
      expect(onLogin).toHaveBeenCalledWith(
        'vehicle-token',
        null,
        'Freezer sign-in needs your account email address'
      );
    });
  });

  it('skips the freezer request and explains when the password is shorter than 6 characters', async () => {
    server.use(http.post('*/auth/login/', () => HttpResponse.json({ token: 'vehicle-token' })));

    const onLogin = vi.fn();
    render(<Login onLogin={onLogin} />);

    await fillAndSubmit({ password: '12345' });

    await waitFor(() => {
      expect(onLogin).toHaveBeenCalledWith(
        'vehicle-token',
        null,
        'Freezer sign-in needs a password of at least 6 characters'
      );
    });
  });

  it.each([
    [400, { username: ['Enter a valid email address.'] }, 'Freezer sign-in needs your account email address'],
    [400, { password: ['too short'] }, 'Freezer sign-in needs a password of at least 6 characters'],
    [429, { detail: 'throttled' }, 'Too many freezer sign-in attempts — try later'],
    [500, null, 'Freezer server error — try again later'],
  ])('maps a freezer %i response to a fixed message without leaking the body', async (status, body, reason) => {
    server.use(
      http.post('*/auth/login/', () => HttpResponse.json({ token: 'vehicle-token' })),
      http.post('*/auth/token/', () =>
        body ? HttpResponse.json(body, { status }) : new HttpResponse('<html>Traceback DEBUG</html>', { status })
      )
    );

    const onLogin = vi.fn();
    render(<Login onLogin={onLogin} />);

    await fillAndSubmit();

    await waitFor(() => {
      expect(onLogin).toHaveBeenCalledWith('vehicle-token', null, reason);
    });
  });
});
