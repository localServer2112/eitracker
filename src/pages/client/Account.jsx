import { useAuth } from '@/context/AuthContext';
import { Button } from '@/components/ui/button';

export default function Account() {
  const { session, logout } = useAuth();
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-[560px] p-4 md:p-6 flex flex-col gap-4">
        <h1 className="text-xl font-bold tracking-tight">Account</h1>
        <div className="rounded-xl bg-background border border-border p-4">
          <div className="text-xs text-muted-foreground">Signed in as</div>
          <div className="text-sm font-medium break-all">{session?.email || 'Your account'}</div>
        </div>
        <Button variant="outline" onClick={logout} className="w-full min-h-[44px]">Sign out</Button>
      </div>
    </div>
  );
}
