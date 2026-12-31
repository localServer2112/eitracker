import { useMemo } from 'react';
import { Link } from 'react-router-dom';

const count = (items, status) => items.filter((i) => i.status === status).length;

/* eslint-disable react/prop-types -- codebase does not use PropTypes */
function Tile({ label, value, tone, to }) {
  return (
    <Link to={to} className="rounded-xl bg-background border border-border p-4 hover:bg-muted/50 transition-colors min-h-[44px]">
      <div className={`text-3xl font-bold ${tone}`}>{value}</div>
      <div className="text-xs text-muted-foreground mt-1">{label}</div>
    </Link>
  );
}

function Group({ title, unavailable, items, to }) {
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <h2 className="text-sm font-medium text-muted-foreground">{title}</h2>
      {unavailable ? (
        <p className="rounded-xl border border-dashed border-border bg-background p-4 text-sm text-muted-foreground">{unavailable}</p>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          <Tile label="Total" value={items.length} tone="text-foreground" to={to} />
          <Tile label="Online" value={count(items, 'online')} tone="text-emerald-600" to={to} />
          <Tile label="Attention" value={count(items, 'attention')} tone="text-amber-500" to={to} />
          <Tile label="Offline" value={count(items, 'offline')} tone="text-red-500" to={to} />
        </div>
      )}
    </section>
  );
}

export default function AdminOverview({ vans, freezers, hasVans, hasFreezers }) {
  const vanList = useMemo(() => Object.values(vans), [vans]);
  const freezerList = useMemo(() => Object.values(freezers), [freezers]);
  const lowBattery = freezerList.filter((f) => f.battery_percent != null && f.battery_percent < 30).length;

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-[1100px] p-4 md:p-6 flex flex-col gap-6">
        <h1 className="text-xl font-bold tracking-tight">Fleet overview</h1>
        <Group title="Freezers" items={freezerList} to="/admin/freezers" unavailable={hasFreezers ? null : 'Freezer data is unavailable for this account.'} />
        {hasFreezers && lowBattery > 0 && (
          <p role="status" className="text-sm text-amber-600">{lowBattery} {lowBattery === 1 ? 'freezer has' : 'freezers have'} a battery below 30%.</p>
        )}
        <Group title="Vans" items={vanList} to="/admin/vans" unavailable={hasVans ? null : 'Van access is unavailable for this account.'} />
      </div>
    </div>
  );
}
