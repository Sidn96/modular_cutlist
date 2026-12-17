import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Logo } from '../../components/common/ui';

export function AuthLayout({ title, children, footer }: { title: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="grid-bg flex min-h-screen items-center justify-center bg-bg px-4">
      <div className="w-full max-w-sm">
        <Link to="/" className="mb-6 flex justify-center" aria-label="Panelura home"><Logo /></Link>
        <div className="rounded-[14px] border border-line bg-surface p-6 shadow-[0_20px_60px_rgb(0_0_0/.45)]">
          <h1 className="mb-5 text-lg font-semibold">{title}</h1>
          {children}
        </div>
        {footer && <div className="mt-4 text-center text-sm text-muted">{footer}</div>}
      </div>
    </div>
  );
}
