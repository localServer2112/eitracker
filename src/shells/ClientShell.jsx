import { NavLink, Outlet } from 'react-router-dom';
import { Snowflake, Map as MapIcon, User, LogOut } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAuth } from '@/context/AuthContext';
import { useFreezerData } from '@/hooks/useFreezerData';

const NAV = [
  { to: '/freezers', label: 'Freezers', icon: Snowflake },
  { to: '/map', label: 'Map', icon: MapIcon },
  { to: '/account', label: 'Account', icon: User },
];

const linkClass = ({ isActive }) =>
  cn(
    'flex items-center gap-2 text-[13px] font-medium transition-colors',
    isActive ? 'text-foreground' : 'text-muted-foreground hover:text-foreground'
  );

// Clients only ever see freezers assigned to them. This shell mounts the
// freezer feed and nothing else: no vans, no users.
export default function ClientShell() {
  const { session, logout, freezerUnauthorized } = useAuth();
  const data = useFreezerData(session?.freezerToken, { onUnauthorized: freezerUnauthorized });

  return (
    <div className="flex flex-col h-full w-full bg-muted/30">
      <header className="flex items-center justify-between px-4 md:px-6 h-14 bg-[#111111] border-b border-white/5 shrink-0">
        <span className="text-[#4ade80] font-bold text-[17px] tracking-wide">Eja-iCe</span>
        <nav aria-label="Primary" className="hidden md:flex items-center gap-6 [&_a]:text-gray-300">
          {NAV.map(({ to, label }) => (
            <NavLink key={to} to={to} className={linkClass}>{label}</NavLink>
          ))}
        </nav>
        <button
          onClick={logout}
          aria-label="Sign out"
          title="Sign out"
          className="text-gray-400 hover:text-red-400 transition-colors cursor-pointer"
        >
          <LogOut className="w-[18px] h-[18px]" />
        </button>
      </header>

      <main className="flex-1 relative overflow-hidden min-h-0">
        <Outlet context={data} />
      </main>

      <nav aria-label="Primary" className="md:hidden grid grid-cols-3 bg-background border-t border-border shrink-0">
        {NAV.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) =>
              cn('flex flex-col items-center justify-center gap-1 min-h-[56px] text-[11px]', isActive ? 'text-foreground font-medium' : 'text-muted-foreground')
            }
          >
            <Icon className="w-5 h-5" aria-hidden="true" />
            {label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
