import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import Header from '@/components/Header';
import MapView from '@/components/MapView';
import VansListModal from '@/components/VansListModal';
import FreezerListModal from '@/components/FreezerListModal';
import AdminOverview from '@/pages/admin/AdminOverview';
import { useAuth } from '@/context/AuthContext';
import { useSensorDataRealtime } from '@/hooks/useSensorDataRealtime';
import { useFreezerData } from '@/hooks/useFreezerData';

const TABS = [
  { id: 'overview', label: 'Overview', path: '/admin' },
  { id: 'maps', label: 'Maps', path: '/admin/map' },
  { id: 'vans', label: 'Vans', path: '/admin/vans' },
  { id: 'fridges', label: 'Freezers', path: '/admin/freezers' },
];

// Admins see every van and freezer. Vans need the van token; freezers need
// the freezer token. Either can be missing (e.g. a van-only account).
export default function AdminShell() {
  const { session, logout, notice, freezerUnauthorized } = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [selectedVan, setSelectedVan] = useState(null);
  const [selectedFreezer, setSelectedFreezer] = useState(null);

  const vanToken = session?.vanToken || null;
  const freezerToken = session?.freezerToken || null;

  const { vans, connected: vansConnected, error: vansError } = useSensorDataRealtime(vanToken);
  const { freezers, connected: freezersConnected, error: freezersError } = useFreezerData(freezerToken, {
    onUnauthorized: freezerUnauthorized,
  });

  const active = TABS.find((t) => t.path === pathname.replace(/\/+$/, '') || (t.path === '/admin' && pathname === '/admin/'));
  if (!active) return <Navigate to="/admin" replace />;

  const connection = {
    vans: vanToken ? { connected: vansConnected, error: vansError } : undefined,
    freezers: { connected: freezersConnected, error: freezersError || (freezerToken ? null : notice), enabled: Boolean(freezerToken) },
  };

  const currentSelectedVan = selectedVan ? vans[selectedVan.vehicle_plate_number] || selectedVan : null;
  const currentSelectedFreezer = selectedFreezer ? freezers[selectedFreezer.device_id] || selectedFreezer : null;
  const onMap = active.id !== 'overview';

  const pickVan = (van) => { setSelectedVan(van); setSelectedFreezer(null); };
  const pickFreezer = (f) => { setSelectedFreezer(f); setSelectedVan(null); };
  const toMap = () => navigate('/admin/map');

  return (
    <div className="flex flex-col h-full w-full bg-muted/30">
      <Header
        tabs={TABS}
        activeTab={active.id}
        onTabChange={(id) => navigate(TABS.find((t) => t.id === id).path)}
        onLogout={logout}
        connection={connection}
      />

      <main className="flex-1 relative overflow-hidden">
        {!onMap && (
          <AdminOverview vans={vans} freezers={freezers} hasVans={Boolean(vanToken)} hasFreezers={Boolean(freezerToken)} />
        )}

        {/* The map stays mounted across tabs so its viewport survives navigation. */}
        <div className={onMap ? 'absolute inset-0' : 'hidden'}>
          <MapView
            vans={vans}
            selectedVan={active.id === 'maps' ? currentSelectedVan : null}
            onSelectVan={pickVan}
            freezers={freezers}
            selectedFreezer={active.id === 'maps' ? currentSelectedFreezer : null}
            onSelectFreezer={pickFreezer}
          />
        </div>

        {active.id === 'vans' && (
          <VansListModal vans={vans} token={vanToken} onSelectVan={pickVan} onSwitchToMap={toMap} />
        )}
        {active.id === 'fridges' && (
          <FreezerListModal
            freezers={freezers}
            token={freezerToken}
            onUnauthorized={freezerUnauthorized}
            onSelectFreezer={pickFreezer}
            onSwitchToMap={toMap}
          />
        )}
      </main>
    </div>
  );
}
