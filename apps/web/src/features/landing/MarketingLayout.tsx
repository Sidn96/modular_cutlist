import type { ReactNode } from 'react';
import { Link, NavLink } from 'react-router';
import { Logo } from '../../components/common/ui';

export function MarketingLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-bg text-fg">
      <header className="glass sticky top-0 z-20 border-x-0 border-t-0">
        <div className="mx-auto flex max-w-6xl items-center gap-6 px-6 py-3.5">
          <Link to="/" aria-label="Panelura home"><Logo /></Link>
          <nav className="flex gap-1 text-sm" aria-label="Site">
            <NavLink to="/pricing" className={({ isActive }) => `rounded-lg px-3 py-1.5 ${isActive ? 'text-fg' : 'text-muted hover:text-fg'}`}>Pricing</NavLink>
          </nav>
          <nav className="ml-auto flex gap-2 text-sm">
            <Link to="/login" className="rounded-lg px-3 py-1.5 text-muted hover:text-fg">Sign in</Link>
            <Link to="/register" className="rounded-lg bg-accent px-3.5 py-1.5 font-medium text-white hover:bg-accent/85">Start free</Link>
          </nav>
        </div>
      </header>
      <main>{children}</main>
      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-4 px-6 py-8 text-xs text-muted">
          <Logo compact />
          <span className="eyebrow">Design. Optimize. Manufacture.</span>
          <span className="ml-auto">Prices in INR, GST included. Made for Indian furniture workshops.</span>
        </div>
      </footer>
    </div>
  );
}
