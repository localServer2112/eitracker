import { deriveStatus } from './deviceStatus';

export const FREEZER_API_BASE = import.meta.env.VITE_FREEZER_API_BASE || '/freezer-api/v1';

export const ENDPOINTS = {
  token: '/auth/token/',
  lastAll: '/freezer-data/last/all/',
  lastAllSerial: '/freezer-data/last/all/serial/',
  device: (id) => `/freezer-data/device/${encodeURIComponent(id)}/`,
  freezers: '/freezers/',
  export: '/freezer-data/export/',
};

const DEVICE_ID_RE = /^[A-Za-z0-9_.:-]{1,100}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// The backend can emit non-finite floats (and 500s on them), or strings, so
// every numeric field is treated as number | null on the client.
export const finiteOrNull = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};

export const validLat = (v) => {
  const n = finiteOrNull(v);
  return n !== null && n >= -90 && n <= 90 ? n : null;
};

export const validLng = (v) => {
  const n = finiteOrNull(v);
  return n !== null && n >= -180 && n <= 180 ? n : null;
};

export const networkStatus = (s) =>
  s === null || s === undefined ? 'unknown' : s >= 5 ? 'strong' : s >= 4 ? 'good' : s >= 2 ? 'fair' : 'weak';

// Number rounded to `digits`, or null. Safe for strings / NaN (unlike `.toFixed`).
export const fmt = (v, digits = 2) => {
  const n = finiteOrNull(v);
  return n === null ? null : Number(n.toFixed(digits));
};

const cleanString = (v, max = 100) => {
  if (typeof v !== 'string' && typeof v !== 'number') return null;
  const s = String(v).trim();
  return s && s.length <= max ? s : null;
};

const validTimestamp = (v) => {
  if (typeof v !== 'string' || !v) return null;
  return Number.isFinite(Date.parse(v)) ? v : null;
};

// Allowlist normaliser: unknown backend fields (e.g. a numeric registry
// `status`) are dropped so they can never clobber client-derived state.
export function normalizeReading(raw, nowMs = Date.now()) {
  if (!raw || typeof raw !== 'object') return null;
  const deviceId = cleanString(raw.device_id);
  if (!deviceId) return null;

  const battery = finiteOrNull(raw.battery_percent);
  const lat = validLat(raw.lat);
  const lng = validLng(raw.lng);
  const hasPosition = lat !== null && lng !== null && !(lat === 0 && lng === 0);
  const signal = finiteOrNull(raw.network_signal);
  const lastSeen = validTimestamp(raw.created_at);

  return {
    device_id: deviceId,
    reading_id: finiteOrNull(raw.id),
    batch_code: cleanString(raw.batch_code),
    serial_number: cleanString(raw.serial_number),
    chip_mac: cleanString(raw.chip_mac),
    temperature: finiteOrNull(raw.temperature),
    battery_percent: battery === null ? null : Math.min(100, Math.max(0, battery)),
    current_generation: finiteOrNull(raw.current_generation),
    current_consumption: finiteOrNull(raw.current_consumption),
    energy_generation: finiteOrNull(raw.energy_generation),
    energy_consumption: finiteOrNull(raw.energy_consumption),
    network_signal: signal,
    latitude: hasPosition ? lat : null,
    longitude: hasPosition ? lng : null,
    network_status: networkStatus(signal),
    last_seen: lastSeen,
    status: deriveStatus(lastSeen, nowMs),
  };
}

// Registry rows carry no telemetry. `status` is an integer power state
// (0 Off / 1 On) and is stored as `power_state` to avoid colliding with the
// derived online/attention/offline `status`. client_* fields are dropped (PII
// of other tenants).
export function normalizeRegistry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const deviceId = cleanString(raw.device_id);
  if (!deviceId) return null;
  return {
    device_id: deviceId,
    registry_id: finiteOrNull(raw.id),
    batch_code: cleanString(raw.batch_code),
    serial_number: cleanString(raw.serial_number),
    chip_mac: cleanString(raw.chip_mac),
    power_state: raw.status === 1 ? 'on' : raw.status === 0 ? 'off' : null,
  };
}

export class FreezerHttpError extends Error {
  // kind: 'unauthorized' | 'forbidden' | 'bad_request' | 'client' | 'server'
  //       | 'network' | 'timeout' | 'bad_json' | 'bad_content' | 'aborted'
  constructor(status, kind) {
    super(`Freezer API ${kind}${status ? ` (${status})` : ''}`);
    this.name = 'FreezerHttpError';
    this.status = status;
    this.kind = kind;
  }
}

// fetch wrapper: token header, caller abort + timeout, classified errors.
// Never puts the token or a response body into an error message.
async function request(path, token, { signal, timeoutMs = 15000, headers = {}, base = FREEZER_API_BASE } = {}) {
  const ctrl = new AbortController();
  let timedOut = false;
  const onAbort = () => ctrl.abort();
  if (signal) {
    if (signal.aborted) ctrl.abort();
    else signal.addEventListener('abort', onAbort, { once: true });
  }
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, timeoutMs);

  try {
    try {
      return await fetch(`${base}${path}`, {
        headers: { Authorization: `Token ${token}`, ...headers },
        signal: ctrl.signal,
      });
    } catch {
      if (signal?.aborted) throw new FreezerHttpError(0, 'aborted');
      throw new FreezerHttpError(0, timedOut ? 'timeout' : 'network');
    }
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

export async function freezerGet(path, token, opts = {}) {
  const res = await request(path, token, { ...opts, headers: { Accept: 'application/json' } });
  if (res.status === 401 || res.status === 403) throw new FreezerHttpError(res.status, 'unauthorized');
  if (res.status >= 500) throw new FreezerHttpError(res.status, 'server');
  if (!res.ok) throw new FreezerHttpError(res.status, 'client');
  try {
    return await res.json();
  } catch {
    throw new FreezerHttpError(res.status, 'bad_json');
  }
}

// Small concurrency pool; always settles, results keep input order.
export async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      try {
        results[i] = { status: 'fulfilled', value: await fn(items[i], i) };
      } catch (reason) {
        results[i] = { status: 'rejected', reason };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

const REGISTRY_TTL_MS = 10 * 60 * 1000;
const DEVICE_FETCH_CONCURRENCY = 4;

// Latest telemetry for every freezer, as normalised records. Falls back when
// the primary list endpoint 500s (e.g. the backend's NaN serialisation bug):
//   1. /freezer-data/last/all/
//   2. /freezers/ registry + per-device telemetry (one bad device fails alone)
// /freezer-data/last/all/serial/ is deliberately not used: it 500s after ~30 s
// (verified 2026-10-07), which would also outlast the client timeout.
// `cache` is a caller-owned object holding the registry between polls.
export async function fetchFreezerSnapshot(token, { signal, cache = {}, nowMs = Date.now() } = {}) {
  const asReadings = (list) => {
    if (!Array.isArray(list)) throw new FreezerHttpError(200, 'bad_json');
    return list.map((r) => normalizeReading(r, nowMs)).filter(Boolean);
  };
  const recoverable = (e) => e instanceof FreezerHttpError && (e.kind === 'server' || e.kind === 'bad_json');

  try {
    return { records: asReadings(await freezerGet(ENDPOINTS.lastAll, token, { signal })), degraded: false, message: null };
  } catch (e) {
    if (!recoverable(e)) throw e;
  }

  if (!cache.registry || nowMs - cache.at > REGISTRY_TTL_MS) {
    const list = await freezerGet(ENDPOINTS.freezers, token, { signal });
    if (!Array.isArray(list)) throw new FreezerHttpError(200, 'bad_json');
    cache.registry = list.map(normalizeRegistry).filter(Boolean);
    cache.at = nowMs;
  }

  const results = await mapLimit(cache.registry, DEVICE_FETCH_CONCURRENCY, (reg) =>
    freezerGet(ENDPOINTS.device(reg.device_id), token, { signal })
  );

  let ok = 0;
  const records = [];
  results.forEach((r, i) => {
    const reg = cache.registry[i];
    if (r.status === 'rejected' && r.reason?.kind === 'unauthorized') throw r.reason;
    if (r.status === 'rejected' && r.reason?.kind === 'aborted') throw r.reason;
    const reading = r.status === 'fulfilled' ? normalizeReading({ ...r.value, device_id: reg.device_id }, nowMs) : null;
    if (reading) ok++;
    // Registry-only stub: listed, offline, no telemetry.
    const base = reading || normalizeReading({ device_id: reg.device_id }, nowMs);
    records.push({
      ...base,
      batch_code: base.batch_code || reg.batch_code,
      serial_number: base.serial_number || reg.serial_number,
      chip_mac: base.chip_mac || reg.chip_mac,
      power_state: reg.power_state,
    });
  });

  return {
    records,
    degraded: true,
    message: ok === 0 ? 'Freezer data temporarily unavailable' : ok < records.length ? 'Some freezer readings are unavailable' : null,
  };
}

// --- CSV export (GET /freezer-data/export/, admin only) ---

export function buildExportQuery({ deviceIds = [], startDate = '', endDate = '' } = {}) {
  if (startDate && !DATE_RE.test(startDate)) return { error: 'Check the dates or device selection' };
  if (endDate && !DATE_RE.test(endDate)) return { error: 'Check the dates or device selection' };
  if (startDate && endDate && startDate > endDate) return { error: 'Start date must be before end date' };
  if (deviceIds.some((id) => !DEVICE_ID_RE.test(id))) return { error: 'Check the dates or device selection' };

  const params = new URLSearchParams();
  if (deviceIds.length) params.set('freezer_ids', deviceIds.join(','));
  if (startDate) params.set('start_date', startDate);
  if (endDate) params.set('end_date', endDate);
  return { params };
}

export const EXPORT_ERROR_MESSAGES = {
  forbidden: 'Export is limited to admin accounts',
  bad_request: 'Check the dates or device selection',
  unauthorized: 'Freezer session expired — sign in again',
  network: 'Cannot reach the freezer server',
  timeout: 'The export timed out — try a smaller date range',
};

export async function exportFreezerCsv(token, opts = {}) {
  const { params, error } = buildExportQuery(opts);
  if (error) throw new FreezerHttpError(0, 'bad_request');

  const qs = params.toString();
  const res = await request(`${ENDPOINTS.export}${qs ? `?${qs}` : ''}`, token, {
    signal: opts.signal,
    timeoutMs: 60000,
    headers: { Accept: 'text/csv' },
  });
  if (res.status === 401) throw new FreezerHttpError(401, 'unauthorized');
  if (res.status === 403) throw new FreezerHttpError(403, 'forbidden');
  if (res.status === 400) throw new FreezerHttpError(400, 'bad_request');
  if (res.status >= 500) throw new FreezerHttpError(res.status, 'server');
  if (!res.ok) throw new FreezerHttpError(res.status, 'client');
  // An HTML error page must never be saved as a .csv.
  if (!(res.headers.get('content-type') || '').toLowerCase().startsWith('text/csv')) {
    throw new FreezerHttpError(res.status, 'bad_content');
  }

  const [from, to] = [opts.startDate, opts.endDate];
  const stamp = from || to ? `${from || 'start'}_${to || 'now'}` : new Date().toISOString().slice(0, 10);
  const scope = opts.deviceIds?.length === 1 ? opts.deviceIds[0] : 'freezers';
  return { blob: await res.blob(), filename: `${scope}-${stamp}.csv`.replace(/[^A-Za-z0-9_.-]/g, '_') };
}
