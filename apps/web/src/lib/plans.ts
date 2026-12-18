import { FAIR_USE, fmtRupees, GST_REGISTERED, gstOfInclusive, type Entitlements, type PlanDefinition } from '@panelura/contracts';


const NESTING = { basic: 'Basic nesting (1 strategy)', standard: 'Optimized nesting (6 strategies)', advanced: 'Advanced nesting (30 strategies)' } as const;
const INVENTORY = { none: '', basic: 'Sheet stock inventory', full: 'Stock, offcuts and reservations' } as const;

const projectsLine = (e: Entitlements) =>
  e.maxProjects === null ? `Unlimited projects (fair use: ${FAIR_USE.maxProjects.toLocaleString('en-IN')} active)` : `${e.maxProjects} project${e.maxProjects === 1 ? '' : 's'}`;
const dxfLine = (e: Entitlements) =>
  e.dxfExport === 'full' ? 'Unlimited DXF exports' : e.dxfExport === 'limited' ? `DXF exports (${e.dxfMonthlyLimit} / month)` : '';

/** Everything a plan includes, as positive statements (nothing it lacks). */
export function featureLines(e: Entitlements): string[] {
  return [
    projectsLine(e),
    'All cabinet types, hardware and costs',
    'Cut list and sheet layouts',
    e.view3d ? '3D visualization' : '',
    e.pdfExport && e.csvExport ? 'PDF and CSV exports' : '',
    NESTING[e.nestingLevel],
    dxfLine(e),
    INVENTORY[e.inventory],
    `${e.maxMembers} team member${e.maxMembers === 1 ? '' : 's'}`,
    e.prioritySupport ? 'Priority support' : '',
  ].filter(Boolean);
}

/**
 * Card copy: the lowest plan lists what it includes; every other plan says
 * "Everything in <previous>, plus:" and lists only what it adds or raises.
 */
export function planHighlights(plan: PlanDefinition, previous?: PlanDefinition): { intro: string | null; lines: string[] } {
  if (!previous) return { intro: null, lines: featureLines(plan.entitlements) };
  const before = new Set(featureLines(previous.entitlements));
  return { intro: `Everything in ${previous.name}, plus:`, lines: featureLines(plan.entitlements).filter((l) => !before.has(l)) };
}

export function priceLabel(p: PlanDefinition) {
  return `₹${(p.pricePaise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}
export const gstNote = (p: PlanDefinition) =>
  !p.pricePaise ? 'No card needed' : GST_REGISTERED ? `incl. ${fmtRupees(gstOfInclusive(p.pricePaise))} GST (18%)` : 'Billed monthly, cancel any time';
