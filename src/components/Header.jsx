import { cn } from '@/lib/utils';
import { Fish, ChevronDown, LogOut } from 'lucide-react';

const TABS = [
  { id: 'maps', label: 'Maps' },
  { id: 'vans', label: 'Vans' },
  { id: 'fridges', label: 'Freezers' },
];

/* eslint-disable react/prop-types -- codebase does not use PropTypes; connection is a plain summary object, see src/hooks/useSensorDataRealtime.js */
function ConnectionStatus({ connection }) {
  const vans = connection?.vans;
  const freezers = connection?.freezers;

  const vansDown = Boolean(vans) && (vans.connected === false || Boolean(vans.error));
  const freezersEnabled = Boolean(freezers?.enabled);
  const freezersDown = freezersEnabled && (freezers.connected === false || Boolean(freezers.error));

  const isDown = vansDown || freezersDown;

  let label = 'Live';
  let title;
  if (vansDown && freezersDown) {
    label = 'Connection lost';
    title = vans.error || freezers.error;
  } else if (vansDown) {
    label = 'Vans feed lost';
    title = vans.error;
  } else if (freezersDown) {
    label = 'Freezer feed lost';
    title = freezers.error;
  }

  return (
    <div
      className="flex items-center gap-1.5 text-[11px] text-gray-400"
      title={title}
    >
      <span
        className={cn(
          'w-1.5 h-1.5 rounded-full',
          isDown ? 'bg-red-500 animate-pulse-dot' : 'bg-emerald-500'
        )}
      />
      <span className={cn(isDown && 'text-red-400')}>{label}</span>
    </div>
  );
}
/* eslint-enable react/prop-types */

// eslint-disable-next-line react/prop-types -- codebase does not use PropTypes; connection is a plain summary object, see src/hooks/useSensorDataRealtime.js
export default function Header({ activeTab, onTabChange, onLogout, connection, tabs = TABS }) {
  return (
    <header className="relative z-50 flex items-center justify-between px-6 h-[64px] bg-[#111111] border-b border-white/5">
      {/* Brand */}
      <div className="flex items-center gap-2">
        <span className="text-[#4ade80] font-bold text-[17px] tracking-wide">
          Eja-iCe
        </span>
        <Fish className="w-5 h-5 text-gray-400 -rotate-12" strokeWidth={1.5} />
      </div>

      {/* Nav Tabs */}
      <nav className="absolute left-1/2 -translate-x-1/2 flex items-center gap-0.5 bg-[#1a1a1a] rounded-lg p-1 border border-white/5">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            onClick={() => onTabChange(tab.id)}
            className={cn(
              'px-5 py-1.5 rounded-md text-[13px] font-medium transition-all duration-200 cursor-pointer',
              activeTab === tab.id
                ? 'bg-white text-gray-900 shadow-sm'
                : 'text-gray-400 hover:text-gray-200 hover:bg-white/5'
            )}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      {/* Right actions */}
      <div className="flex items-center gap-4">
        <ConnectionStatus connection={connection} />
        <button
          onClick={onLogout}
          className="text-gray-400 hover:text-red-400 transition-colors cursor-pointer"
          title="Logout"
        >
          <LogOut className="w-[18px] h-[18px]" />
        </button>
        <div className="flex items-center gap-2 cursor-pointer group">
          <div className="w-8 h-8 rounded-full bg-gradient-to-br from-sky-400 to-indigo-500 flex items-center justify-center ring-2 ring-white/10 group-hover:ring-white/25 transition-all overflow-hidden">
            <span className="text-white text-xs font-semibold">T</span>
          </div>
          <ChevronDown className="w-3.5 h-3.5 text-gray-500 group-hover:text-gray-300 transition-colors" />
        </div>
      </div>
    </header>
  );
}
