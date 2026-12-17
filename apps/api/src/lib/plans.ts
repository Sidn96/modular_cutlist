import type { Entitlements, PlanCode } from '@cutlist/contracts';

export interface PlanDefinition {
  code: PlanCode;
  name: string;
  /** Monthly price in paise, inclusive of 18% GST. 0 for free. */
  pricePaise: number;
  entitlements: Entitlements;
}

export const PLANS: Record<PlanCode, PlanDefinition> = {
  free: {
    code: 'free', name: 'Free', pricePaise: 0,
    entitlements: { maxProjects: 3, maxMembers: 1, csvExport: true, pdfExport: false, dxfExport: false, inventory: false, monthlyExports: 10 },
  },
  starter: {
    code: 'starter', name: 'Starter', pricePaise: 99_900,
    entitlements: { maxProjects: 50, maxMembers: 1, csvExport: true, pdfExport: true, dxfExport: false, inventory: false, monthlyExports: null },
  },
  professional: {
    code: 'professional', name: 'Professional', pricePaise: 249_900,
    entitlements: { maxProjects: null, maxMembers: 3, csvExport: true, pdfExport: true, dxfExport: true, inventory: false, monthlyExports: null },
  },
  workshop: {
    code: 'workshop', name: 'Workshop', pricePaise: 599_900,
    entitlements: { maxProjects: null, maxMembers: 10, csvExport: true, pdfExport: true, dxfExport: true, inventory: true, monthlyExports: null },
  },
};

/** Paid features stay on while a payment is retried (past_due) and stop once halted or cancelled. */
export function effectivePlan(plan: PlanCode, status: string): PlanCode {
  return status === 'active' || status === 'past_due' ? plan : 'free';
}
