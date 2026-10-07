import { useEffect, useRef, useState } from 'react';
import { deriveStatus } from '../lib/deviceStatus';
import { fetchFreezerSnapshot, FreezerHttpError } from '../lib/freezerApi';

const POLL_MS = 120000;
const MAX_BACKOFF_MS = 600000;
const STALE_REFETCH_MS = 30000;
const STATUS_TICK_MS = 30000;
const RETAIN_MISSING_MS = 24 * 60 * 60 * 1000;

const ERROR_MESSAGES = {
  unauthorized: 'Freezer session expired — sign in again',
  network: 'Connection error',
  timeout: 'Connection error',
};

const sameRecord = (a, b) => {
  const keys = Object.keys(b);
  return keys.length === Object.keys(a).length && keys.every((k) => a[k] === b[k]);
};

// Merge a fresh snapshot into the previous map in one pass, keeping object
// identity for unchanged devices (so memoised markers/rows skip re-rendering)
// and keeping recently-seen devices that are absent from this response.
function mergeSnapshot(prev, records, nowMs) {
  const next = {};
  for (const rec of records) {
    const old = prev[rec.device_id];
    next[rec.device_id] = old && sameRecord(old, rec) ? old : rec;
  }
  for (const [id, old] of Object.entries(prev)) {
    if (next[id]) continue;
    const seen = old.last_seen ? Date.parse(old.last_seen) : NaN;
    if (Number.isFinite(seen) && nowMs - seen < RETAIN_MISSING_MS) {
      const status = deriveStatus(old.last_seen, nowMs);
      next[id] = status === old.status ? old : { ...old, status };
    }
  }
  return next;
}

export function useFreezerData(token, { onUnauthorized } = {}) {
  const [freezers, setFreezers] = useState({});
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState(null);
  const [degraded, setDegraded] = useState(false);
  const [lastUpdated, setLastUpdated] = useState(null);

  const onUnauthorizedRef = useRef(onUnauthorized);
  useEffect(() => {
    onUnauthorizedRef.current = onUnauthorized;
  }, [onUnauthorized]);

  useEffect(() => {
    if (!token) return;

    const controller = new AbortController();
    const { signal } = controller;
    const cache = {};
    let timer = null;
    let inflight = null;
    let failures = 0;
    let updatedAt = 0;
    let stopped = false;

    const schedule = () => {
      clearTimeout(timer);
      if (stopped || document.hidden) return;
      const backoff = Math.min(POLL_MS * 2 ** failures, MAX_BACKOFF_MS);
      const jitter = 1 + (Math.random() - 0.5) * 0.2;
      timer = setTimeout(poll, failures ? backoff : POLL_MS * jitter);
    };

    const runPoll = async () => {
      try {
        const now = Date.now();
        const { records, degraded: isDegraded, message } = await fetchFreezerSnapshot(token, { signal, cache, nowMs: now });
        if (signal.aborted) return;
        failures = 0;
        updatedAt = now;
        setFreezers((prev) => mergeSnapshot(prev, records, now));
        setConnected(true);
        setDegraded(isDegraded);
        setError(message);
        setLastUpdated(now);
      } catch (err) {
        if (signal.aborted || (err instanceof FreezerHttpError && err.kind === 'aborted')) return;
        if (err instanceof FreezerHttpError && err.kind === 'unauthorized') {
          stopped = true;
          setConnected(false);
          setError(ERROR_MESSAGES.unauthorized);
          onUnauthorizedRef.current?.();
          return;
        }
        failures += 1;
        // A failed poll never blanks existing data. Only report the feed as
        // lost once it has been silent for two poll intervals.
        if (Date.now() - updatedAt > POLL_MS * 2) setConnected(false);
        setError(ERROR_MESSAGES[err?.kind] || 'Failed to fetch data');
      }
    };

    // One request at a time; concurrent triggers reuse the running one.
    function poll() {
      if (!inflight) {
        inflight = runPoll().finally(() => {
          inflight = null;
          schedule();
        });
      }
      return inflight;
    }

    const onVisibility = () => {
      if (document.hidden) {
        clearTimeout(timer);
      } else if (Date.now() - updatedAt > STALE_REFETCH_MS) {
        clearTimeout(timer);
        poll();
      } else {
        schedule();
      }
    };

    // Let stale devices decay to attention/offline between polls (no network).
    const statusTick = setInterval(() => {
      const now = Date.now();
      setFreezers((prev) => {
        let changed = false;
        const next = {};
        for (const [id, f] of Object.entries(prev)) {
          const status = deriveStatus(f.last_seen, now);
          if (status !== f.status) changed = true;
          next[id] = status === f.status ? f : { ...f, status };
        }
        return changed ? next : prev;
      });
    }, STATUS_TICK_MS);

    document.addEventListener('visibilitychange', onVisibility);
    if (!document.hidden) poll();

    return () => {
      stopped = true;
      controller.abort();
      clearTimeout(timer);
      clearInterval(statusTick);
      document.removeEventListener('visibilitychange', onVisibility);
      // Never carry one session's freezers into the next (logout / re-login).
      setFreezers({});
      setConnected(false);
      setError(null);
      setDegraded(false);
      setLastUpdated(null);
    };
  }, [token]);

  return { freezers, connected, error, degraded, lastUpdated };
}
