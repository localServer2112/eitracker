import { Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { homePathFor } from '@/lib/auth';
import { RedirectIfAuthed, RequireRole } from '@/components/RouteGuards';
import Login from '@/components/Login';
import Register from '@/components/Register';
import ClientShell from '@/shells/ClientShell';
import AdminShell from '@/shells/AdminShell';
import ClientHome from '@/pages/client/ClientHome';
import ClientFreezerDetail from '@/pages/client/ClientFreezerDetail';
import ClientMap from '@/pages/client/ClientMap';
import Account from '@/pages/client/Account';

function HomeRedirect() {
  const { session, role } = useAuth();
  return <Navigate to={session ? homePathFor(role) : '/login'} replace />;
}

export default function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route element={<RedirectIfAuthed />}>
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
        </Route>

        <Route element={<RequireRole role="client" />}>
          <Route element={<ClientShell />}>
            <Route path="/freezers" element={<ClientHome />} />
            <Route path="/freezers/:deviceId" element={<ClientFreezerDetail />} />
            <Route path="/map" element={<ClientMap />} />
            <Route path="/account" element={<Account />} />
          </Route>
        </Route>

        <Route element={<RequireRole role="admin" />}>
          <Route path="/admin/*" element={<AdminShell />} />
        </Route>

        <Route path="*" element={<HomeRedirect />} />
      </Routes>
    </AuthProvider>
  );
}
