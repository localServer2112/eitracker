import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  finiteOrNull,
  validLat,
  validLng,
  networkStatus,
  fmt,
  normalizeReading,
  normalizeRegistry,
  freezerGet,
  buildExportQuery,
  exportFreezerCsv,
  fetchFreezerSnapshot,
  FreezerHttpError,
} from './freezerApi';

const NOW = Date.parse('2026-10-07T12:00:00Z');
const RECENT = new Date(NOW - 60 * 1000).toISOString();

const res = (body, init = {}) =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
    ...init,
  });

afterEach(() => vi.unstubAllGlobals());

describe('number guards', () => {
  it('finiteOrNull rejects non-finite values and accepts numeric strings', () => {
    for (const v of [NaN, Infinity, -Infinity, '', 'NaN', 'abc', undefined, null]) {
      expect(finiteOrNull(v)).toBeNull();
    }
    expect(finiteOrNull('3.5')).toBe(3.5);
    expect(finiteOrNull(0)).toBe(0);
  });

  it('validLat / validLng enforce ranges', () => {
    expect(validLat(91)).toBeNull();
    expect(validLat(-90)).toBe(-90);
    expect(validLng(181)).toBeNull();
    expect(validLng('3.9')).toBe(3.9);
  });

  it('networkStatus maps boundaries and treats missing as unknown', () => {
    expect(networkStatus(null)).toBe('unknown');
    expect([5, 4, 2, 1, 0].map(networkStatus)).toEqual(['strong', 'good', 'fair', 'weak', 'weak']);
  });

  it('fmt is safe for strings and NaN (unlike toFixed)', () => {
    expect(fmt('1.2345')).toBe(1.23);
    expect(fmt(NaN)).toBeNull();
    expect(fmt(null)).toBeNull();
    expect(fmt(2, 3)).toBe(2);
  });
});

describe('normalizeReading', () => {
  it('nulls positions that are 0,0, out of range, or half-missing', () => {
    expect(normalizeReading({ device_id: 'A', lat: 0, lng: 0 }, NOW)).toMatchObject({ latitude: null, longitude: null });
    expect(normalizeReading({ device_id: 'A', lat: 95, lng: 3 }, NOW).latitude).toBeNull();
    expect(normalizeReading({ device_id: 'A', lat: 7 }, NOW).longitude).toBeNull();
    expect(normalizeReading({ device_id: 'A', lat: 7.1, lng: 3.9 }, NOW)).toMatchObject({ latitude: 7.1, longitude: 3.9 });
  });

  it('drops unknown keys so a numeric backend status cannot clobber derived status', () => {
    const r = normalizeReading(
      { device_id: 'A', status: 1, client_email: 'x@y.z', foo: 'bar', created_at: RECENT },
      NOW
    );
    expect(r.status).toBe('online');
    expect(r).not.toHaveProperty('client_email');
    expect(r).not.toHaveProperty('foo');
  });

  it('does not fabricate a last_seen: a missing/invalid created_at is offline', () => {
    expect(normalizeReading({ device_id: 'A' }, NOW)).toMatchObject({ last_seen: null, status: 'offline' });
    expect(normalizeReading({ device_id: 'A', created_at: 'garbage' }, NOW)).toMatchObject({ last_seen: null, status: 'offline' });
  });

  it('nulls NaN-ish metrics, clamps battery, rejects bad ids', () => {
    const r = normalizeReading({ device_id: 'A', temperature: 'NaN', battery_percent: 140, network_signal: null }, NOW);
    expect(r.temperature).toBeNull();
    expect(r.battery_percent).toBe(100);
    expect(r.network_status).toBe('unknown');
    expect(normalizeReading({ device_id: '  ' }, NOW)).toBeNull();
    expect(normalizeReading({ device_id: 'x'.repeat(101) }, NOW)).toBeNull();
    expect(normalizeReading(null, NOW)).toBeNull();
  });
});

describe('normalizeRegistry', () => {
  it('maps the integer status to power_state and drops client fields', () => {
    const on = normalizeRegistry({ id: 3, device_id: 'A', status: 1, client_email: 'x@y.z', client_user_id: 9 });
    expect(on).toMatchObject({ device_id: 'A', registry_id: 3, power_state: 'on' });
    expect(on).not.toHaveProperty('client_email');
    expect(on).not.toHaveProperty('client_user_id');
    expect(normalizeRegistry({ device_id: 'A', status: 0 }).power_state).toBe('off');
    expect(normalizeRegistry({ device_id: 'A' }).power_state).toBeNull();
  });
});

describe('freezerGet', () => {
  it('classifies 401, 5xx html, network failure, and invalid json', async () => {
    const cases = [
      [() => res({}, { status: 401 }), 'unauthorized'],
      [() => res('<html>Traceback</html>', { status: 500 }), 'server'],
      [() => res('not json'), 'bad_json'],
      [() => res({}, { status: 404 }), 'client'],
    ];
    for (const [make, kind] of cases) {
      vi.stubGlobal('fetch', vi.fn(async () => make()));
      await expect(freezerGet('/x/', 'fake-token')).rejects.toMatchObject({ kind });
    }
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('down'); }));
    await expect(freezerGet('/x/', 'fake-token')).rejects.toMatchObject({ kind: 'network' });
  });

  it('times out and never leaks the token in error messages', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn((_u, { signal }) => new Promise((_, rej) => signal.addEventListener('abort', () => rej(new Error('aborted'))))));
    const p = freezerGet('/x/', 'super-secret-token', { timeoutMs: 1000 });
    const assertion = expect(p).rejects.toSatisfy((e) => e.kind === 'timeout' && !e.message.includes('super-secret-token'));
    await vi.advanceTimersByTimeAsync(1001);
    await assertion;
    vi.useRealTimers();
  });

  it('sends the Token auth header', async () => {
    const f = vi.fn(async () => res([]));
    vi.stubGlobal('fetch', f);
    await freezerGet('/freezer-data/last/all/', 'fake-token');
    expect(f.mock.calls[0][1].headers.Authorization).toBe('Token fake-token');
  });
});

describe('fetchFreezerSnapshot fallback chain', () => {
  const route = (map) =>
    vi.fn(async (url) => {
      const key = Object.keys(map).find((k) => url.includes(k));
      return key ? map[key]() : res({}, { status: 404 });
    });

  it('falls back to registry + per-device; one failing device stays listed as offline', async () => {
    vi.stubGlobal('fetch', route({
      '/device/B/': () => res('boom', { status: 500 }),
      '/device/A/': () => res({ device_id: 'A', temperature: -15, created_at: RECENT }),
      '/freezers/': () => res([{ id: 1, device_id: 'A', status: 1, serial_number: 'S1' }, { id: 2, device_id: 'B', status: 0 }]),
      '/last/all/': () => res('x', { status: 500 }),
    }));
    const out = await fetchFreezerSnapshot('fake-token', { nowMs: NOW });
    const byId = Object.fromEntries(out.records.map((r) => [r.device_id, r]));
    expect(byId.A).toMatchObject({ temperature: -15, status: 'online', power_state: 'on', serial_number: 'S1' });
    expect(byId.B).toMatchObject({ status: 'offline', network_status: 'unknown', power_state: 'off', temperature: null });
    expect(out.degraded).toBe(true);
    expect(out.message).toBe('Some freezer readings are unavailable');
  });

  it('does not fall back on 401', async () => {
    const f = route({ '/last/all/': () => res({}, { status: 401 }) });
    vi.stubGlobal('fetch', f);
    await expect(fetchFreezerSnapshot('fake-token', { nowMs: NOW })).rejects.toMatchObject({ kind: 'unauthorized' });
    expect(f).toHaveBeenCalledTimes(1);
  });
});

describe('export', () => {
  it('buildExportQuery validates dates and device ids', () => {
    expect(buildExportQuery({ startDate: '2026-10-01', endDate: '2026-10-07', deviceIds: ['A-1', 'B_2'] }).params.toString())
      .toBe('freezer_ids=A-1%2CB_2&start_date=2026-10-01&end_date=2026-10-07');
    expect(buildExportQuery({ startDate: '10/01/2026' }).error).toBeTruthy();
    expect(buildExportQuery({ startDate: '2026-10-08', endDate: '2026-10-01' }).error).toBeTruthy();
    expect(buildExportQuery({ deviceIds: ['a b'] }).error).toBeTruthy();
    expect(buildExportQuery({ deviceIds: ['x/../y'] }).error).toBeTruthy();
  });

  it('maps statuses and rejects non-csv bodies', async () => {
    const kinds = [[403, 'forbidden'], [400, 'bad_request'], [401, 'unauthorized'], [500, 'server']];
    for (const [status, kind] of kinds) {
      vi.stubGlobal('fetch', vi.fn(async () => new Response('x', { status })));
      await expect(exportFreezerCsv('fake-token')).rejects.toMatchObject({ kind });
    }
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>', { status: 200, headers: { 'content-type': 'text/html' } })));
    await expect(exportFreezerCsv('fake-token')).rejects.toMatchObject({ kind: 'bad_content' });
  });

  it('returns a sanitised filename for a csv response', async () => {
    const f = vi.fn(async () => new Response('id,device_id\n', { status: 200, headers: { 'content-type': 'text/csv; charset=utf-8' } }));
    vi.stubGlobal('fetch', f);
    const out = await exportFreezerCsv('fake-token', { deviceIds: ['FZ-01'], startDate: '2026-10-01', endDate: '2026-10-07' });
    expect(out.filename).toBe('FZ-01-2026-10-01_2026-10-07.csv');
    expect(f.mock.calls[0][0]).toContain('/freezer-data/export/?freezer_ids=FZ-01');
    expect(FreezerHttpError).toBeDefined();
  });
});
