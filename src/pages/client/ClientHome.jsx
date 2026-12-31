import { useMemo, useState } from 'react';
import { useNavigate, useOutletContext } from 'react-router-dom';
import { Search } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { MiniMetric, StatusIndicator } from '@/components/ui/metrics';
import { timeSince } from '@/lib/time';
import { fmt } from '@/lib/freezerApi';

const ORDER = { attention: 0, offline: 1, online: 2 };
const SUMMARY = [
  { key: 'online', label: 'Online', tone: 'text-emerald-600' },
  { key: 'attention', label: 'Attention', tone: 'text-amber-500' },
  { key: 'offline', label: 'Offline', tone: 'text-red-500' },
];

export default function ClientHome() {
  const { freezers, connected, error, degraded } = useOutletContext();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');

  const list = useMemo(
    () => Object.values(freezers).sort((a, b) => (ORDER[a.status] ?? 1) - (ORDER[b.status] ?? 1) || a.device_id.localeCompare(b.device_id)),
    [freezers]
  );
  const counts = useMemo(() => {
    const c = { online: 0, attention: 0, offline: 0 };
    list.forEach((f) => { c[f.status] = (c[f.status] || 0) + 1; });
    return c;
  }, [list]);
  const q = search.trim().toLowerCase();
  const visible = q
    ? list.filter((f) => [f.device_id, f.batch_code, f.serial_number].some((v) => v?.toLowerCase().includes(q)))
    : list;

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-[1100px] p-4 md:p-6 flex flex-col gap-4">
        <h1 className="text-xl font-bold tracking-tight">My freezers</h1>

        {error && (
          <p role="status" className="rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300 text-sm px-3 py-2">
            {degraded || connected ? error : `${error} — showing the last known data`}
          </p>
        )}

        <div className="grid grid-cols-3 gap-2">
          {SUMMARY.map(({ key, label, tone }) => (
            <div key={key} className="rounded-xl bg-background border border-border p-3">
              <div className={`text-2xl font-bold ${tone}`}>{counts[key] || 0}</div>
              <div className="text-xs text-muted-foreground">{label}</div>
            </div>
          ))}
        </div>

        {list.length > 0 && (
          <div className="relative">
            <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by device ID or batch"
              aria-label="Search freezers"
              className="pl-9 h-11 rounded-xl"
            />
          </div>
        )}

        {list.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-background p-8 text-center text-sm text-muted-foreground">
            {connected ? 'No freezers are assigned to you yet. Contact your administrator.' : 'Loading your freezers…'}
          </div>
        ) : visible.length === 0 ? (
          <div className="py-10 text-center text-sm text-muted-foreground">No results</div>
        ) : (
          <ul className="grid gap-2 md:grid-cols-2">
            {visible.map((f) => (
              <li key={f.device_id}>
                <button
                  onClick={() => navigate(`/freezers/${encodeURIComponent(f.device_id)}`)}
                  className="w-full text-left rounded-xl bg-background border border-border p-4 hover:bg-muted/50 transition-colors min-h-[44px]"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-bold truncate">
                        {f.device_id}{f.batch_code && ` | ${f.batch_code}`}
                      </div>
                      <div className="text-[11px] text-muted-foreground">Last seen {timeSince(f.last_seen)}</div>
                    </div>
                    <StatusIndicator status={f.status} />
                  </div>
                  <div className="flex items-center gap-5 mt-2">
                    <MiniMetric label="Temperature" value={f.temperature} unit="°C" />
                    <MiniMetric label="Battery" value={f.battery_percent} unit="%" />
                    <MiniMetric label="Energy cons" value={fmt(f.energy_consumption)} unit="kWh" />
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
