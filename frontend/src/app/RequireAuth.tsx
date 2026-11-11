import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../features/auth/AuthContext';

export function RequireAuth() {
  const { user, expired, signedOut } = useAuth();
  const location = useLocation();
  return user ? (
    <Outlet />
  ) : (
    <Navigate
      replace
      to={
        signedOut
          ? '/login?reason=signed_out'
          : `/login?${expired ? 'reason=expired&' : ''}next=${encodeURIComponent(location.pathname + location.search)}`
      }
    />
  );
}
export function PublicAuth() {
  const { user } = useAuth();
  return user ? <Navigate replace to="/" /> : <Outlet />;
}
