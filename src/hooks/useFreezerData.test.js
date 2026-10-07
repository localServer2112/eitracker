import { renderHook, waitFor, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, afterAll } from 'vitest';
import { setupServer } from 'msw/node';
import { http, HttpResponse } from 'msw';
import { useFreezerData } from './useFreezerData';

// Recent timestamps so status/staleness derivation (plan 002) still lands on
// "online" if/when that logic replaces the current hardcoded status.
const RECENT_ISO = new Date().toISOString();

const server = setupServer(
  http.get('*/freezer-data/last/all/', () => {
    return HttpResponse.json([
      {
        device_id: 'FZ-01',
        lat: 7.1,
        lng: 3.9,
        network_signal: 4,
        created_at: RECENT_ISO,
      },
    ]);
  })
);

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

describe('useFreezerData', () => {
  it('fetches freezer data and maps lat/lng + network_signal to latitude/longitude/network_status', async () => {
    const { result } = renderHook(() => useFreezerData('fake-login-token'));

    await waitFor(() => {
      expect(Object.keys(result.current.freezers).length).toBe(1);
    });

    const freezer = result.current.freezers['FZ-01'];
    expect(freezer).toBeDefined();
    expect(freezer.latitude).toBe(7.1);
    expect(freezer.longitude).toBe(3.9);
    expect(freezer.network_status).toBe('good');
    expect(freezer.last_seen).toBe(RECENT_ISO);
  });

  it('maps network_signal boundaries to strong/fair/weak', async () => {
    server.use(
      http.get('*/freezer-data/last/all/', () => {
        return HttpResponse.json([
          { device_id: 'FZ-STRONG', lat: 1, lng: 1, network_signal: 5, created_at: RECENT_ISO },
          { device_id: 'FZ-FAIR', lat: 2, lng: 2, network_signal: 2, created_at: RECENT_ISO },
          { device_id: 'FZ-WEAK', lat: 3, lng: 3, network_signal: 0, created_at: RECENT_ISO },
        ]);
      })
    );

    const { result } = renderHook(() => useFreezerData('fake-login-token'));

    await waitFor(() => {
      expect(Object.keys(result.current.freezers).length).toBe(3);
    });

    expect(result.current.freezers['FZ-STRONG'].network_status).toBe('strong');
    expect(result.current.freezers['FZ-FAIR'].network_status).toBe('fair');
    expect(result.current.freezers['FZ-WEAK'].network_status).toBe('weak');
  });

  it('ignores records without a device_id', async () => {
    server.use(
      http.get('*/freezer-data/last/all/', () => {
        return HttpResponse.json([
          { lat: 5, lng: 5, network_signal: 5, created_at: RECENT_ISO },
        ]);
      })
    );

    const { result } = renderHook(() => useFreezerData('fake-login-token'));

    // Give the fetch a chance to resolve; state should remain empty throughout.
    await waitFor(() => {
      expect(result.current.connected).toBe(true);
    });

    expect(Object.keys(result.current.freezers).length).toBe(0);
  });

  it('does not fetch when there is no token (post-plan-001, loginToken is the only token path; pre-001 this test also requires VITE_FREEZER_TOKEN to be unset)', async () => {
    // No .env file exists in this worktree, so VITE_FREEZER_TOKEN is unset here regardless
    // of which version of useFreezerData is active. onUnhandledRequest: 'error' (see server.listen
    // above) means any unexpected request would fail the test suite.
    const { result } = renderHook(() => useFreezerData(null));

    // Allow any microtasks/effects to flush.
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(result.current.freezers).toEqual({});
    expect(result.current.connected).toBe(false);
  });
});

describe('useFreezerData resilience', () => {
  it('falls back to registry + per-device reads when last/all 500s and flags degraded', async () => {
    server.use(
      http.get('*/freezer-data/last/all/', () => new HttpResponse('<html>NaN</html>', { status: 500 })),
      http.get('*/freezers/', () => HttpResponse.json([{ id: 1, device_id: 'FZ-S', status: 1 }])),
      http.get('*/freezer-data/device/FZ-S/', () =>
        HttpResponse.json({ device_id: 'FZ-S', lat: 7, lng: 3, network_signal: 3, created_at: RECENT_ISO })
      )
    );
    const { result } = renderHook(() => useFreezerData('fake-login-token'));
    await waitFor(() => expect(result.current.freezers['FZ-S']).toBeDefined());
    expect(result.current.degraded).toBe(true);
    expect(result.current.connected).toBe(true);
    expect(result.current.freezers['FZ-S'].power_state).toBe('on');
  });

  it('lists a device with null metrics and no position without throwing', async () => {
    server.use(
      http.get('*/freezer-data/last/all/', () =>
        HttpResponse.json([{ device_id: 'FZ-N', temperature: null, lat: null, lng: null, network_signal: null, created_at: RECENT_ISO }])
      )
    );
    const { result } = renderHook(() => useFreezerData('fake-login-token'));
    await waitFor(() => expect(result.current.freezers['FZ-N']).toBeDefined());
    expect(result.current.freezers['FZ-N']).toMatchObject({ temperature: null, latitude: null, network_status: 'unknown' });
  });

  it('does not carry freezers across a token change (logout)', async () => {
    const { result, rerender } = renderHook(({ t }) => useFreezerData(t), { initialProps: { t: 'fake-login-token' } });
    await waitFor(() => expect(Object.keys(result.current.freezers)).toContain('FZ-01'));
    rerender({ t: null });
    await waitFor(() => expect(result.current.freezers).toEqual({}));
  });
});

describe('useFreezerData scheduling', () => {
  const ok = () =>
    new Response(JSON.stringify([{ device_id: 'FZ-T', lat: 7, lng: 3, created_at: new Date().toISOString() }]), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  const fail = () => new Response('x', { status: 500 });
  const advance = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
  const setHidden = (hidden) => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
  };
  const lastAllCalls = (f) => f.mock.calls.filter(([u]) => u.endsWith('/freezer-data/last/all/')).length;

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    setHidden(false);
  });

  it('keeps last-known data on a failed poll instead of blanking', async () => {
    const f = vi.fn().mockResolvedValueOnce(ok()).mockImplementation(async () => fail());
    vi.stubGlobal('fetch', f);
    const { result } = renderHook(() => useFreezerData('fake-login-token'));
    await advance(10);
    expect(result.current.freezers['FZ-T']).toBeDefined();

    await advance(140000);
    expect(result.current.freezers['FZ-T']).toBeDefined();
    expect(result.current.error).toBe('Failed to fetch data');
    expect(result.current.connected).toBe(true); // silent < 2 intervals
  });

  it('calls onUnauthorized once on 401 and stops polling', async () => {
    const f = vi.fn(async () => new Response('{}', { status: 401 }));
    vi.stubGlobal('fetch', f);
    const onUnauthorized = vi.fn();
    const { result } = renderHook(() => useFreezerData('fake-login-token', { onUnauthorized }));
    await advance(10);
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect(result.current.error).toMatch(/session expired/i);
    const calls = f.mock.calls.length;
    await advance(10 * 60 * 1000);
    expect(f.mock.calls.length).toBe(calls);
  });

  it('aborts the in-flight request on unmount', async () => {
    let aborted = false;
    vi.stubGlobal('fetch', vi.fn((_u, { signal }) => new Promise((_, rej) => signal.addEventListener('abort', () => { aborted = true; rej(new Error('x')); }))));
    const { unmount } = renderHook(() => useFreezerData('fake-login-token'));
    await advance(10);
    unmount();
    expect(aborted).toBe(true);
  });

  it('pauses while hidden and refetches on return when data is stale', async () => {
    const f = vi.fn(async () => ok());
    vi.stubGlobal('fetch', f);
    renderHook(() => useFreezerData('fake-login-token'));
    await advance(10);
    expect(lastAllCalls(f)).toBe(1);

    setHidden(true);
    await advance(5 * 60 * 1000);
    expect(lastAllCalls(f)).toBe(1);

    setHidden(false);
    await advance(10);
    expect(lastAllCalls(f)).toBe(2);
  });

  it('backs off after consecutive failures', async () => {
    const f = vi.fn(async () => fail());
    vi.stubGlobal('fetch', f);
    renderHook(() => useFreezerData('fake-login-token'));
    await advance(10);
    const polls = () => f.mock.calls.filter(([u]) => u.endsWith('/freezer-data/last/all/')).length;
    expect(polls()).toBe(1);
    await advance(130000); // failures=1 -> 240s wait: not yet
    expect(polls()).toBe(1);
    await advance(120000); // past 240s
    expect(polls()).toBe(2);
    await advance(250000); // failures=2 -> 480s wait: not yet
    expect(polls()).toBe(2);
  });
});
