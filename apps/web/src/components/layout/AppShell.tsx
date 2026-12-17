import { useEffect } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from 'react-router';
import { useSession } from '../../stores/session';
import { ErrorBoundary, PageLoader } from '../common/ui';

const NAV = [
  ['/app', 'Projects'],
  ['/app/materials', 'Materials'],
  ['/app/inventory', 'Inventory'],
  ['/app/team', 'Team'],
  ['/app/billing', 'Billing'],
] as const;

export function AppShell() {
  const { me, status, load, logout } = useSession();
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    if (status === 'loading') void load();
  }, [status, load]);

  if (status === 'loading') return <PageLoader />;
  if (!me) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />;

  return (
    <div className="flex min-h-screen flex-col bg-slate-100">
      <header className="flex items-center gap-6 bg-slate-900 px-5 py-2.5 text-white">
        <Link to="/app" className="text-sm font-semibold">Cut-List Planner</Link>
        <nav className="flex gap-1">
          {NAV.map(([to, label]) => (
            <NavLink key={to} to={to} end={to === '/app'} className={({ isActive }) => `rounded px-3 py-1 text-sm ${isActive ? 'bg-white/15' : 'text-white/70 hover:text-white'}`}>
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-3 text-sm">
          <span className="text-white/60">{me.org.name} · {me.plan}</span>
          <NavLink to="/app/profile" className="text-white/80 hover:text-white">{me.user.name}</NavLink>
          <button className="text-white/60 hover:text-white" onClick={async () => { await logout(); navigate('/login'); }}>Sign out</button>
        </div>
      </header>
      {!me.user.emailVerified && (
        <div className="bg-amber-50 px-5 py-2 text-xs text-amber-800">Please confirm your email address using the link we sent you.</div>
      )}
      <main className="flex-1">
        <ErrorBoundary>
          <Outlet />
        </ErrorBoundary>
      </main>
    </div>
  );
}
