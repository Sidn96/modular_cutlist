import { useEffect, useState } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from 'react-router';
import { PLANS } from '@panelura/contracts';
import { useSession } from '../../stores/session';
import { Badge, ErrorBoundary, Logo, PageLoader } from '../common/ui';
import { VerifyBanner } from './VerifyBanner';

const NAV = [
  ['/app', 'Projects'],
  ['/measure', 'Measure'],
  ['/app/materials', 'Materials'],
  ['/app/inventory', 'Inventory'],
  ['/app/team', 'Team'],
  ['/app/billing', 'Billing'],
] as const;

export function AppShell() {
  const { me, status, load, logout } = useSession();
  const location = useLocation();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (status === 'loading') void load();
  }, [status, load]);
  useEffect(() => setMenuOpen(false), [location.pathname]);
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  if (status === 'loading') return <PageLoader />;
  if (!me) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />;

  const nav = me.user.platformAdmin ? [...NAV, ['/app/admin', 'Admin'] as const] : NAV;
  const links = nav.map(([to, label]) => (
    <NavLink key={to} to={to} end={to === '/app'} className={({ isActive }) => `rounded-lg px-3 py-1.5 text-sm transition ${isActive ? 'bg-accent/15 text-fg shadow-[inset_0_0_0_1px_rgb(120_101_255/.45)]' : 'text-muted hover:text-fg'}`}>
      {label}
    </NavLink>
  ));

  return (
    <div className="flex min-h-screen flex-col bg-bg">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded focus:bg-accent focus:px-3 focus:py-1 focus:text-white">Skip to content</a>
      <header className="glass sticky top-0 z-30 flex items-center gap-5 border-x-0 border-t-0 px-5 py-2.5">
        <Link to="/app" aria-label="Panelura home"><Logo compact /></Link>
        <nav className="hidden gap-1 md:flex" aria-label="Main">{links}</nav>
        <div className="ml-auto hidden items-center gap-3 text-sm md:flex">
          <span className="text-muted">{me.org.name}</span>
          <Link to="/app/billing"><Badge tone={me.plan === 'free' ? 'neutral' : 'accent'}>{PLANS[me.plan].name}</Badge></Link>
          <NavLink to="/app/profile" className="text-fg/80 hover:text-fg">{me.user.name}</NavLink>
          <button className="text-muted hover:text-fg" onClick={async () => { await logout(); navigate('/login'); }}>Sign out</button>
        </div>
        <button className="ml-auto rounded-lg border border-line px-3 py-1 text-sm md:hidden" aria-expanded={menuOpen} aria-controls="mobile-nav" aria-label={menuOpen ? 'Close menu' : undefined} onClick={() => setMenuOpen((o) => !o)}>
          {menuOpen ? (
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" className="my-0.5">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          ) : 'Menu'}
        </button>
        {menuOpen && (
          <nav id="mobile-nav" aria-label="Main" className="absolute inset-x-0 top-full flex max-h-[calc(100dvh-3.5rem)] flex-col gap-1 overflow-y-auto border-b border-line bg-surface p-3 shadow-lg md:hidden">
            {links}
            <NavLink to="/app/profile" className="rounded-lg px-3 py-1.5 text-sm text-muted">Profile</NavLink>
            <button className="rounded-lg px-3 py-1.5 text-left text-sm text-muted" onClick={async () => { await logout(); navigate('/login'); }}>Sign out</button>
          </nav>
        )}
      </header>
      <VerifyBanner me={me} />
      <main id="main" className="flex-1">
        <ErrorBoundary>
          <Outlet />
        </ErrorBoundary>
      </main>
    </div>
  );
}
