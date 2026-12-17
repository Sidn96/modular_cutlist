import { FAIR_USE, PLAN_LIST, type PlanCode, type PlanDefinition } from '@panelura/contracts';
import { featureLines, gstNote, priceLabel } from '../../lib/plans';

type Cell = string | boolean;
const yes = (b: boolean): Cell => b;
const ROWS: [string, (p: PlanDefinition) => Cell][] = [
  ['Monthly price', (p) => priceLabel(p)],
  ['Projects', (p) => (p.entitlements.maxProjects === null ? 'Unlimited*' : String(p.entitlements.maxProjects))],
  ['3D visualization', (p) => yes(p.entitlements.view3d)],
  ['PDF export', (p) => yes(p.entitlements.pdfExport)],
  ['CSV export', (p) => yes(p.entitlements.csvExport)],
  ['Basic furniture design', () => true],
  ['Nesting', (p) => ({ basic: 'Basic', standard: 'Yes', advanced: 'Advanced' })[p.entitlements.nestingLevel]],
  ['DXF export', (p) => (p.entitlements.dxfExport === 'none' ? false : p.entitlements.dxfExport === 'limited' ? `Limited (${p.entitlements.dxfMonthlyLimit}/mo)` : 'Full')],
  ['Material inventory', (p) => (p.entitlements.inventory === 'none' ? false : p.entitlements.inventory === 'basic' ? 'Basic' : 'Yes')],
  ['Team members', (p) => String(p.entitlements.maxMembers)],
  ['Priority support', (p) => yes(p.entitlements.prioritySupport)],
];

function show(c: Cell) {
  if (c === true) return <span className="text-success" aria-label="Yes">✓</span>;
  if (c === false) return <span className="text-muted/60" aria-label="No">—</span>;
  return c;
}

export function ComparisonTable({ current }: { current?: PlanCode }) {
  return (
    <div className="overflow-x-auto rounded-[14px] border border-line bg-surface">
      <table className="min-w-[720px]">
        <caption className="sr-only">Plan comparison</caption>
        <thead>
          <tr>
            <th scope="col" className="w-48">Feature</th>
            {PLAN_LIST.map((p) => <th scope="col" key={p.code} className={`text-right ${p.code === current ? 'text-accent' : ''}`}>{p.name}</th>)}
          </tr>
        </thead>
        <tbody>
          {ROWS.map(([label, f]) => (
            <tr key={label}>
              <th scope="row" className="text-xs font-medium normal-case tracking-normal text-fg">{label}</th>
              {PLAN_LIST.map((p) => <td key={p.code} className="num">{show(f(p))}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="px-4 py-3 text-xs text-muted">* Unlimited plans have a fair-use ceiling of {FAIR_USE.maxProjects.toLocaleString('en-IN')} active projects and {FAIR_USE.monthlyExports.toLocaleString('en-IN')} exported files per workspace per month. All prices are per month in INR and include 18% GST. Billed monthly through Razorpay; cancel any time.</p>
    </div>
  );
}

export function PlanCards({ current, action }: { current?: PlanCode; action: (p: PlanDefinition) => React.ReactNode }) {
  return (
    <div className="grid gap-4 md:grid-cols-3 xl:grid-cols-5">
      {PLAN_LIST.map((p) => (
        <div key={p.code} className={`flex flex-col rounded-[14px] border bg-surface p-5 ${p.code === current ? 'border-accent shadow-[var(--shadow-glow)]' : p.code === 'professional' ? 'border-accent2/50' : 'border-line'}`}>
          <div className="flex items-center justify-between">
            <h3 className="font-semibold">{p.name}</h3>
            {p.code === 'professional' && <span className="text-[10px] uppercase tracking-widest text-accent2">Popular</span>}
          </div>
          <p className="mt-1 text-xs text-muted">{p.tagline}</p>
          <p className="tnum mt-4 text-3xl font-semibold">{priceLabel(p)}<span className="text-sm font-normal text-muted"> / month</span></p>
          <p className="tnum text-[11px] text-muted">{gstNote(p)}</p>
          <ul className="mt-4 flex-1 space-y-1.5 text-xs text-muted">{featureLines(p.entitlements).map((f) => <li key={f} className="flex gap-2"><span className="text-accent">›</span>{f}</li>)}</ul>
          <div className="mt-5">{action(p)}</div>
        </div>
      ))}
    </div>
  );
}
