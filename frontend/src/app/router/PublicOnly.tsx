import { useEffect } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/core/auth';
import { FullPageLoader } from '@/shared/components/feedback';

interface LocationState {
  from?: { pathname: string };
}

/**
 * Si ya hay sesión, el login redirige adentro. Lo hace con una transición de
 * vista: el login se funde en el inicio y la foto viaja hasta el saludo. Donde
 * el navegador no la soporta, es una navegación normal.
 */
export function PublicOnly() {
  const { isAuthenticated, isBootstrapping } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const from = (location.state as LocationState | null)?.from?.pathname ?? '/inicio';

  useEffect(() => {
    if (isAuthenticated) void navigate(from, { replace: true, viewTransition: true });
  }, [isAuthenticated, from, navigate]);

  if (isBootstrapping) return <FullPageLoader />;
  // Mientras sale, se deja la pantalla actual: es la «foto de antes» de la transición.
  return <Outlet />;
}
