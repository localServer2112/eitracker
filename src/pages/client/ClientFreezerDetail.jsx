import { Link, useOutletContext, useParams } from 'react-router-dom';
import { ArrowLeft, MapPin } from 'lucide-react';
import { MetricCell, NetworkBars, StatusIndicator } from '@/components/ui/metrics';
import { timeSince } from '@/lib/time';
import { fmt } from '@/lib/freezerApi';

export default function ClientFreezerDetail() {
  const { deviceId } = useParams();
  const { freezers, connected } = useOutletContext();
  const f = freezers[deviceId];

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-[720px] p-4 md:p-6 flex flex-col gap-4">
        <Link to="/freezers" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground min-h-[44px]">
          <ArrowLeft className="w-4 h-4" aria-hidden="true" /> My freezers
        </Link>

        {!f ? (
          <div className="rounded-xl border border-dashed border-border bg-background p-8 text-center text-sm text-muted-foreground">
            {connected ? 'This freezer was not found in your account.' : 'Loading…'}
          </div>
        ) : (
          <>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h1 className="text-xl font-bold tracking-tight">{f.device_id}</h1>
                <p className="text-sm text-muted-foreground">
                  {[f.batch_code && `Batch ${f.batch_code}`, f.serial_number && `Serial ${f.serial_number}`].filter(Boolean).join(' · ') || 'Freezer unit'}
                </p>
              </div>
              <StatusIndicator status={f.status} />
            </div>

            <div className="rounded-xl bg-background border border-border overflow-hidden">
              <div className="grid grid-cols-3 divide-x divide-border">
                <MetricCell value={f.temperature} unit="°C" label="Temperature" accent accentClass="text-cyan-500" />
                <MetricCell value={f.battery_percent} unit="%" label="Battery" danger={f.battery_percent != null && f.battery_percent < 30} />
                <div className="flex flex-col items-center justify-center py-3 gap-1">
                  <NetworkBars value={f.network_signal ?? 0} />
                  <span className="text-[10px] text-muted-foreground">Signal</span>
                </div>
              </div>
              <div className="grid grid-cols-3 divide-x divide-border border-t border-border">
                <MetricCell value={fmt(f.current_generation)} unit="A" label="Current gen" />
                <MetricCell value={fmt(f.current_consumption)} unit="A" label="Consumption" />
                <MetricCell value={fmt(f.energy_consumption)} unit="kWh" label="Energy cons" />
              </div>
            </div>

            <div className="rounded-xl bg-background border border-border p-4 flex items-center justify-between gap-3">
              <div className="text-sm">
                <div className="text-muted-foreground text-xs">Last seen</div>
                {timeSince(f.last_seen)}
              </div>
              {f.latitude != null && f.longitude != null ? (
                <Link
                  to={`/map?device=${encodeURIComponent(f.device_id)}`}
                  className="inline-flex items-center gap-1.5 text-sm text-blue-500 hover:text-blue-600 min-h-[44px]"
                >
                  <MapPin className="w-4 h-4" aria-hidden="true" /> View on map
                </Link>
              ) : (
                <span className="text-xs text-muted-foreground">No location reported</span>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
