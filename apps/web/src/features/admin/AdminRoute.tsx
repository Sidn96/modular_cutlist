import { lazy, Suspense } from 'react';
import { Navigate } from 'react-router';
import { useSession } from '../../stores/session';
import { PageLoader } from '../../components/common/ui';

// Loaded on demand, and only once the session says this user is a platform admin,
// so the operator console's code is never downloaded by anyone else.
const AdminPage = lazy(() => import('./AdminPage').then((m) => ({ default: m.AdminPage })));

export function AdminRoute() {
  const isAdmin = useSession((s) => s.me?.user.platformAdmin ?? false);
  if (!isAdmin) return <Navigate to="/app" replace />;
  return (
    <Suspense fallback={<PageLoader />}>
      <AdminPage />
    </Suspense>
  );
}
