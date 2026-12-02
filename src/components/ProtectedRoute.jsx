import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import AppLogoLoader from './common/AppLogoLoader';

export default function ProtectedRoute({ allowedRoles = [] }) {
  const { profile, loading, user } = useAuth();
  const location = useLocation();
  const returnTo = encodeURIComponent(`${location.pathname}${location.search}`);

  if (loading) {
    return <AppLogoLoader label="Verifying session..." />;
  }

  // If unauthenticated, redirect to login
  if (!user || !profile) {
    return <Navigate to={`/login?returnTo=${returnTo}`} replace />;
  }

  // If deactivated, redirect to login
  if (profile.is_active === false) {
    return <Navigate to="/login" replace />;
  }

  // First-time login password change mandate
  if (profile.must_change_password) {
    return <Navigate to="/change-password" replace />;
  }

  const userRole = (profile.role || '').toLowerCase();
  const normalizedAllowed = allowedRoles.map((r) => r.toLowerCase());

  // Role authorization check (Admins are granted access across portals)
  if (normalizedAllowed.length > 0 && !normalizedAllowed.includes(userRole) && userRole !== 'admin') {
    return <Navigate to={`/${userRole}/dashboard`} replace />;
  }

  return <Outlet />;
}
