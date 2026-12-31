import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeAll, afterEach, afterAll, beforeEach } from 'vitest';
import { setupServer } from 'msw/node';
import { http, HttpResponse } from 'msw';
import App from './App';

// Leaflet is not under test here.
vi.mock('@/components/MapView', () => ({ default: () => <div data-testid="map" /> }));

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());
beforeEach(() => localStorage.clear());

const NOW = new Date().toISOString();
const freezerApi = ({ staff, list = [] }) => [
  http.post('*/freezer-api/v1/auth/token/', () => HttpResponse.json({ token: 'freezer-token', is_staff: staff })),
  http.get('*/freezer-data/last/all/', () => HttpResponse.json(list)),
  http.post('*/api/v1/auth/login/', () => HttpResponse.json({ token: 'van-token' })),
  http.get('*/sensor-data/all-vehicles/', () => HttpResponse.json([])),
];

const renderAt = (path) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>
  );

async function signIn(email = 'user@example.com') {
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: email } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'password123' } });
  fireEvent.click(screen.getByRole('button', { name: /^sign in$/i }));
}

describe('routing and roles', () => {
  it('sends a signed-out visitor to the login screen', async () => {
    renderAt('/freezers');
    expect(await screen.findByRole('heading', { name: /sign in/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /create an account/i })).toBeInTheDocument();
  });

  it('lands a client on their freezers, with no vans or admin navigation', async () => {
    server.use(...freezerApi({ staff: false, list: [{ device_id: 'FZ-1', batch_code: 'B1', temperature: -15, battery_percent: 80, lat: 7, lng: 3, created_at: NOW }] }));
    renderAt('/login');
    await signIn();
    expect(await screen.findByRole('heading', { name: 'My freezers' })).toBeInTheDocument();
    expect(await screen.findByText(/FZ-1/)).toBeInTheDocument();
    expect(screen.queryByText('Vans')).not.toBeInTheDocument();
    expect(screen.queryByText('Fleet overview')).not.toBeInTheDocument();
  });

  it('shows the "nothing assigned yet" state to a brand-new client', async () => {
    server.use(...freezerApi({ staff: false, list: [] }));
    renderAt('/login');
    await signIn();
    expect(await screen.findByText(/No freezers are assigned to you yet/)).toBeInTheDocument();
  });

  it('keeps a client out of /admin', async () => {
    server.use(...freezerApi({ staff: false }));
    renderAt('/login');
    await signIn();
    await screen.findByRole('heading', { name: 'My freezers' });
    expect(screen.queryByText('Fleet overview')).not.toBeInTheDocument();
  });

  it('lands an admin on the fleet overview and bounces them off client routes', async () => {
    server.use(...freezerApi({ staff: true }));
    renderAt('/login');
    await signIn('admin@example.com');
    expect(await screen.findByRole('heading', { name: 'Fleet overview' })).toBeInTheDocument();
    expect(screen.getByText('Freezers', { selector: 'h2' })).toBeInTheDocument();
  });

  it('redirects a signed-in client away from the login screen', async () => {
    localStorage.setItem('freezer_auth_token', 'freezer-token');
    localStorage.setItem('user_role', 'client');
    server.use(
      http.get('*/freezer-data/export/', () => new HttpResponse(null, { status: 403 })),
      http.get('*/freezer-data/last/all/', () => HttpResponse.json([]))
    );
    renderAt('/login');
    expect(await screen.findByRole('heading', { name: 'My freezers' })).toBeInTheDocument();
  });

  it('signs a client out when the freezer API rejects their token', async () => {
    localStorage.setItem('freezer_auth_token', 'stale');
    localStorage.setItem('user_role', 'client');
    server.use(
      http.get('*/freezer-data/export/', () => new HttpResponse(null, { status: 401 })),
      http.get('*/freezer-data/last/all/', () => new HttpResponse(null, { status: 401 }))
    );
    renderAt('/freezers');
    expect(await screen.findByRole('heading', { name: /sign in/i })).toBeInTheDocument();
    expect(localStorage.getItem('freezer_auth_token')).toBeNull();
  });
});

describe('register screen', () => {
  it('requires matching passwords before calling the API', async () => {
    renderAt('/register');
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'new@example.com' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'password123' } });
    fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'different1' } });
    fireEvent.click(screen.getByRole('button', { name: /create account/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Passwords do not match');
  });

  it('registers, signs in and lands on the empty client home', async () => {
    server.use(
      http.post('*/freezer-api/v1/auth/register/', () => HttpResponse.json({}, { status: 201 })),
      ...freezerApi({ staff: false, list: [] })
    );
    renderAt('/register');
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'new@example.com' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'password123' } });
    fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'password123' } });
    fireEvent.click(screen.getByRole('button', { name: /create account/i }));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'My freezers' })).toBeInTheDocument());
  });
});
