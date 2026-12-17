import type { ReactNode } from 'react';
import { Link, NavLink } from 'react-router';
import { Logo } from '../../components/common/ui';
import { LEGAL_LINKS } from '../legal/links';

export function MarketingLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-bg text-fg">
      <header className="glass sticky top-0 z-20 border-x-0 border-t-0">
        <div className="mx-auto flex max-w-6xl items-center gap-3 whitespace-nowrap px-4 py-3.5 sm:gap-6 sm:px-6">
          <Link to="/" aria-label="Panelura home"><Logo /></Link>
          <nav className="hidden gap-1 text-sm min-[400px]:flex" aria-label="Site">
            <NavLink to="/pricing" className={({ isActive }) => `rounded-lg px-2 py-1.5 sm:px-3 ${isActive ? 'text-fg' : 'text-muted hover:text-fg'}`}>Pricing</NavLink>
          </nav>
          <nav className="ml-auto flex gap-1 text-sm sm:gap-2">
            <Link to="/login" className="rounded-lg px-2 py-1.5 text-muted hover:text-fg sm:px-3">Sign in</Link>
            <Link to="/register" className="rounded-lg bg-accent px-3 py-1.5 font-medium text-white hover:bg-accent/85 sm:px-3.5">Start free</Link>
          </nav>
        </div>
      </header>
      <main>{children}</main>
      <footer className="border-t border-line">
        <div className="mx-auto grid max-w-6xl gap-4 px-6 py-8 text-xs text-muted md:grid-cols-[1fr_auto] md:items-center">
          <div className="flex flex-wrap items-center gap-4">
            <Logo compact />
            <span className="eyebrow">Design. Optimize. Manufacture.</span>
          </div>
          <nav aria-label="Legal" className="flex flex-wrap gap-x-4 gap-y-2">
            <Link to="/pricing" className="hover:text-fg">Pricing</Link>
            {LEGAL_LINKS.map((l) => <Link key={l.to} to={l.to} className="hover:text-fg">{l.label}</Link>)}
          </nav>
          <span className="md:col-span-2">Prices in INR, GST included. Made for Indian furniture workshops.</span>
        </div>
      </footer>
    </div>
  );
}
