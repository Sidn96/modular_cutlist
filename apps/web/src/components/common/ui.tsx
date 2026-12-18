import { Component, useEffect, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type KeyboardEvent, type ReactNode } from 'react';

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost';
const VARIANTS: Record<Variant, string> = {
  primary: 'bg-accent text-white hover:bg-accent/85 border-accent shadow-[0_6px_24px_rgb(120_101_255/.25)]',
  secondary: 'bg-elevated text-fg hover:bg-white/5 border-line',
  danger: 'bg-transparent text-danger hover:bg-danger/10 border-danger/50',
  ghost: 'bg-transparent text-muted hover:text-fg hover:bg-white/5 border-transparent',
};

export function Button({ variant = 'secondary', busy, className = '', children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; busy?: boolean }) {
  return (
    <button
      type="button"
      {...rest}
      disabled={rest.disabled || busy}
      aria-busy={busy || undefined}
      className={`inline-flex items-center justify-center gap-2 rounded-lg border px-3.5 py-1.5 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-45 ${VARIANTS[variant]} ${className}`}
    >
      {busy && <Spinner small />}
      {children}
    </button>
  );
}

export function Field({ label, error, hint, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label: string; error?: string; hint?: string }) {
  return (
    <label className="block text-sm">
      <span className="mb-1.5 block font-medium text-fg">{label}</span>
      <input
        {...rest}
        aria-invalid={Boolean(error)}
        className={`w-full rounded-lg border bg-bg px-3 py-2 text-fg placeholder:text-muted/60 outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/30 ${error ? 'border-danger/60 bg-danger/5' : 'border-line'}`}
      />
      {hint && !error && <span className="mt-1 block text-xs text-muted">{hint}</span>}
      {error && <span className="mt-1 block text-xs text-danger">{error}</span>}
    </label>
  );
}

/**
 * WAI-ARIA tabs: one tab in the Tab order (roving tabindex), arrows/Home/End move and
 * select, each tab controls the panel rendered with `tabPanelProps(idPrefix, current)`.
 */
export function TabList<T extends string>({ tabs, current, onSelect, idPrefix, label }: {
  tabs: readonly (readonly [T, ReactNode])[]; current: T; onSelect: (t: T) => void; idPrefix: string; label: string;
}) {
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    const i = tabs.findIndex(([t]) => t === current);
    const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    const t = tabs[(next + tabs.length) % tabs.length]![0];
    onSelect(t);
    document.getElementById(`${idPrefix}-tab-${t}`)?.focus();
  };
  return (
    <nav className="tabs glass w-fit" role="tablist" aria-label={label} onKeyDown={onKeyDown}>
      {tabs.map(([t, content]) => (
        <button key={t} type="button" role="tab" id={`${idPrefix}-tab-${t}`} aria-controls={`${idPrefix}-panel`} aria-selected={current === t}
          tabIndex={current === t ? 0 : -1} className={current === t ? 'active' : ''} onClick={() => onSelect(t)}>{content}</button>
      ))}
    </nav>
  );
}

export const tabPanelProps = (idPrefix: string, current: string) =>
  ({ role: 'tabpanel', id: `${idPrefix}-panel`, 'aria-labelledby': `${idPrefix}-tab-${current}`, tabIndex: 0 }) as const;

export function Spinner({ small }: { small?: boolean }) {
  return <span role="status" aria-label="Loading" className={`inline-block animate-spin rounded-full border-2 border-current border-t-transparent ${small ? 'h-3 w-3' : 'h-6 w-6'}`} />;
}

export function PageLoader() {
  return <div className="flex h-64 items-center justify-center text-muted"><Spinner /></div>;
}

export function ErrorBanner({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex items-center justify-between gap-4 rounded-lg border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger">
      <span>{message}</span>
      {onRetry && <Button onClick={onRetry}>Try again</Button>}
    </div>
  );
}

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'warning' | 'success'; children: ReactNode }) {
  const c = { info: 'border-accent2/40 bg-accent2/10 text-accent2', warning: 'border-warning/40 bg-warning/10 text-warning', success: 'border-success/40 bg-success/10 text-success' }[tone];
  return <div role="status" className={`rounded-lg border px-4 py-3 text-sm ${c}`}>{children}</div>;
}

export function EmptyState({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="rounded-[14px] border border-dashed border-line bg-surface p-10 text-center">
      <h3 className="text-base font-semibold text-fg">{title}</h3>
      <p className="mx-auto mt-1 max-w-md text-sm text-muted">{body}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Card({ title, actions, children, className = '' }: { title?: string; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-[14px] border border-line bg-surface ${className}`}>
      {(title || actions) && (
        <header className="flex items-center justify-between border-b border-line px-4 py-3">
          <h2 className="text-sm font-semibold text-fg">{title}</h2>
          <div className="flex gap-2">{actions}</div>
        </header>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

export function Badge({ tone = 'neutral', children }: { tone?: 'neutral' | 'accent' | 'success' | 'warning' | 'danger'; children: ReactNode }) {
  const c = { neutral: 'border-line text-muted', accent: 'border-accent/50 text-accent bg-accent/10', success: 'border-success/40 text-success bg-success/10', warning: 'border-warning/40 text-warning bg-warning/10', danger: 'border-danger/40 text-danger bg-danger/10' }[tone];
  return <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${c}`}>{children}</span>;
}

/** Shown where a feature is not in the current plan. The API enforces the same rule. */
export function UpgradeCard({ title, body, plan }: { title: string; body: string; plan: string }) {
  return (
    <div className="m-6 rounded-[14px] border border-accent/40 bg-accent/5 p-6">
      <p className="eyebrow">Available on {plan} and above</p>
      <h3 className="mt-2 text-base font-semibold">{title}</h3>
      <p className="mt-1 max-w-lg text-sm text-muted">{body}</p>
      <a href="/app/billing" className="mt-4 inline-flex rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent/85">See plans</a>
    </div>
  );
}

export function ConfirmDialog({ open, title, body, confirmLabel, danger, busy, onConfirm, onCancel, children }: {
  open: boolean; title: string; body: string; confirmLabel: string; danger?: boolean; busy?: boolean; onConfirm: () => void; onCancel: () => void; children?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} onCancel={onCancel} className="m-auto w-full max-w-md rounded-[14px] p-0 backdrop:bg-black/60 backdrop:backdrop-blur-sm">
      <div className="glass rounded-[14px] p-5">
        <h2 className="text-base font-semibold">{title}</h2>
        <p className="mt-2 text-sm text-muted">{body}</p>
        {children}
        <div className="mt-5 flex justify-end gap-2">
          <Button onClick={onCancel}>Cancel</Button>
          <Button variant={danger ? 'danger' : 'primary'} busy={busy} onClick={onConfirm}>{confirmLabel}</Button>
        </div>
      </div>
    </dialog>
  );
}

export function Logo({ compact }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
        <defs><linearGradient id="oxg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#7865FF" /><stop offset="1" stopColor="#59C8FF" /></linearGradient></defs>
        <rect x="2.5" y="2.5" width="19" height="19" rx="5" fill="none" stroke="url(#oxg)" strokeWidth="2" />
        <path d="M7 12h10M12 7v10" stroke="url(#oxg)" strokeWidth="2" strokeLinecap="round" />
      </svg>
      <span className="brand-mark text-sm text-fg">PANELURA</span>
      {!compact && <span className="sr-only">Design. Optimize. Manufacture.</span>}
    </span>
  );
}

export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return (
        <div className="p-8">
          <ErrorBanner message="This screen hit an unexpected error. Your saved work is safe." onRetry={() => location.reload()} />
        </div>
      );
    }
    return this.props.children;
  }
}
