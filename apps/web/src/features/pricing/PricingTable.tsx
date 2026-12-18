import type { ReactNode } from 'react';
import { FAIR_USE, GST_REGISTERED, PLAN_LIST, type PlanCode, type PlanDefinition } from '@panelura/contracts';
import { gstNote, planHighlights, priceLabel } from '../../lib/plans';

type Cell = string | boolean;
const ROWS: [string, (p: PlanDefinition) => Cell][] = [
  ['Monthly price', (p) => priceLabel(p)],
  ['Projects', (p) => (p.entitlements.maxProjects === null ? 'Unlimited*' : String(p.entitlements.maxProjects))],
  ['All cabinet types & hardware', () => true],
  ['Cut list, sheets & costs', () => true],
  ['3D visualization', (p) => p.entitlements.view3d],
  ['PDF export', (p) => p.entitlements.pdfExport],
  ['CSV export', (p) => p.entitlements.csvExport],
  ['Nesting', (p) => ({ basic: 'Basic', standard: 'Optimized', advanced: 'Advanced' })[p.entitlements.nestingLevel]],
  ['DXF export', (p) => (p.entitlements.dxfExport === 'none' ? false : p.entitlements.dxfExport === 'limited' ? `${p.entitlements.dxfMonthlyLimit} / month` : 'Unlimited')],
  ['Material inventory', (p) => (p.entitlements.inventory === 'none' ? false : p.entitlements.inventory === 'basic' ? 'Sheet stock' : 'Stock & offcuts')],
  ['Team members', (p) => String(p.entitlements.maxMembers)],
  ['Priority support', (p) => p.entitlements.prioritySupport],
];

function show(c: Cell): ReactNode {
  if (c === true) return <span className="text-success" aria-label="Included">✓</span>;
  if (c === false) return <span className="text-muted/50" aria-label="Not included">—</span>;
  return c;
}

export function ComparisonTable({ current }: { current?: PlanCode }) {
  const col = (code: PlanCode) => (code === current ? 'bg-accent/[.07]' : '');
  return (
    <div className="overflow-x-auto rounded-[14px] border border-line bg-surface">
      <table className="min-w-[760px] table-fixed">
        <caption className="sr-only">Plan comparison</caption>
        <colgroup>
          <col className="w-[24%]" />
          {PLAN_LIST.map((p) => <col key={p.code} className="w-[15.2%]" />)}
        </colgroup>
        <thead>
          <tr>
            <th scope="col" className="px-4 py-3">Feature</th>
            {PLAN_LIST.map((p) => (
              <th scope="col" key={p.code} className={`px-2 py-3 text-center ${col(p.code)} ${p.code === current ? 'text-accent' : ''}`}>
                {p.name}{p.code === current && <span className="block text-[9px] tracking-widest">Current</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {ROWS.map(([label, f], i) => (
            <tr key={label}>
              <th scope="row" className="whitespace-normal px-4 text-[13px] font-medium normal-case tracking-normal text-fg">{label}</th>
              {PLAN_LIST.map((p) => (
                <td key={p.code} className={`tnum px-2 text-center ${i === 0 ? 'font-semibold' : ''} ${col(p.code)}`}>{show(f(p))}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="px-4 py-3 text-xs text-muted">* Unlimited plans have a fair-use ceiling of {FAIR_USE.maxProjects.toLocaleString('en-IN')} active projects and {FAIR_USE.monthlyExports.toLocaleString('en-IN')} exported files per workspace per month. All prices are per month in INR{GST_REGISTERED ? ' and include 18% GST' : ''}. Billed monthly through Razorpay; cancel any time.</p>
    </div>
  );
}

export function PlanCards({ current, action }: { current?: PlanCode; action: (p: PlanDefinition) => ReactNode }) {
  return (
    <div className="grid gap-4 md:grid-cols-3 xl:grid-cols-5">
      {PLAN_LIST.map((p, i) => {
        const { intro, lines } = planHighlights(p, PLAN_LIST[i - 1]);
        return (
          <div key={p.code} className={`flex flex-col rounded-[14px] border bg-surface p-4 xl:p-5 ${p.code === current ? 'border-accent shadow-[var(--shadow-glow)]' : p.code === 'professional' ? 'border-accent2/50' : 'border-line'}`}>
            <div className="flex min-h-6 items-center justify-between gap-2">
              <h3 className="font-semibold">{p.name}</h3>
              {p.code === current
                ? <span className="text-[10px] uppercase tracking-widest text-accent">Your plan</span>
                : p.code === 'professional' && <span className="text-[10px] uppercase tracking-widest text-accent2">Popular</span>}
            </div>
            <p className="mt-1 text-xs xl:min-h-12 leading-4 text-muted">{p.tagline}</p>
            <p className="tnum mt-4 text-3xl font-semibold">{priceLabel(p)}<span className="text-sm font-normal text-muted"> / month</span></p>
            <p className="tnum text-[11px] text-muted">{gstNote(p)}</p>
            {intro && <p className="mt-4 text-xs font-medium text-fg">{intro}</p>}
            <ul className={`${intro ? 'mt-2' : 'mt-4'} flex-1 space-y-1.5 text-xs text-muted`}>
              {lines.map((f) => <li key={f} className="flex gap-2"><span className="text-success" aria-hidden>✓</span>{f}</li>)}
            </ul>
            <div className="mt-5 flex min-h-9 flex-col justify-end">{action(p)}</div>
          </div>
        );
      })}
    </div>
  );
}
