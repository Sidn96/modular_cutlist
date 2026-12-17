import { FAIR_USE, fmtRupees, gstOfInclusive, type Entitlements, type PlanDefinition } from '@panelura/contracts';

/** Human-readable, honest feature lines for a plan (limits shown with their numbers). */
export function featureLines(e: Entitlements): string[] {
  return [
    e.maxProjects === null ? `Unlimited projects (fair use: ${FAIR_USE.maxProjects.toLocaleString('en-IN')} active)` : `${e.maxProjects} project${e.maxProjects === 1 ? '' : 's'}`,
    e.view3d ? '3D visualization' : 'Cut list and sheet layouts (no 3D)',
    e.pdfExport && e.csvExport ? 'PDF and CSV exports' : 'No file exports',
    { basic: 'Basic nesting (1 strategy)', standard: 'Optimized nesting (6 strategies)', advanced: 'Advanced nesting (30 strategies)' }[e.nestingLevel],
    e.dxfExport === 'full' ? 'Unlimited DXF exports' : e.dxfExport === 'limited' ? `DXF exports (${e.dxfMonthlyLimit} / month)` : 'No DXF export',
    { none: 'No inventory', basic: 'Sheet stock inventory', full: 'Stock, offcuts and reservations' }[e.inventory],
    `${e.maxMembers} team member${e.maxMembers === 1 ? '' : 's'}`,
    ...(e.prioritySupport ? ['Priority support'] : []),
  ];
}

export function priceLabel(p: PlanDefinition) {
  return `₹${(p.pricePaise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}
export const gstNote = (p: PlanDefinition) => (p.pricePaise ? `incl. ${fmtRupees(gstOfInclusive(p.pricePaise))} GST (18%)` : 'No card needed');
