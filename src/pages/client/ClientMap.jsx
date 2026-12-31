import { useState } from 'react';
import { useOutletContext, useSearchParams } from 'react-router-dom';
import MapView from '@/components/MapView';

const NO_VANS = {};

export default function ClientMap() {
  const { freezers } = useOutletContext();
  const [params] = useSearchParams();
  const [picked, setPicked] = useState(null);

  const deviceId = picked === undefined ? null : picked?.device_id ?? params.get('device');
  const selected = deviceId ? freezers[deviceId] || null : null;

  return (
    <div className="absolute inset-0">
      <MapView
        vans={NO_VANS}
        selectedVan={null}
        onSelectVan={() => {}}
        freezers={freezers}
        selectedFreezer={selected}
        onSelectFreezer={(f) => setPicked(f || undefined)}
      />
    </div>
  );
}
