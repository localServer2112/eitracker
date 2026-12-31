import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { homePathFor } from '@/lib/auth';

// UX gating only. The backend is what actually enforces who can see what.
// eslint-disable-next-line react/prop-types -- codebase does not use PropTypes
export function RequireRole({ role }) {
  const auth = useAuth();
  if (!auth.session) return <Navigate to="/login" replace />;
  if (auth.role !== role) return <Navigate to={homePathFor(auth.role)} replace />;
  return <Outlet />;
}

export function RedirectIfAuthed() {
  const auth = useAuth();
  if (auth.session) return <Navigate to={homePathFor(auth.role)} replace />;
  return <Outlet />;
}
