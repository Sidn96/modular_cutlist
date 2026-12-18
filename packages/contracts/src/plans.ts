// The single source of truth for Panelura's plans and entitlements.
// The API enforces these values; the web app only displays them.
// Changing a price or limit here is a business decision: see docs/decisions/0011.
import type { NestLevel } from './engine.js';

export const PLAN_CODES = ['free', 'basic', 'starter', 'professional', 'workshop'] as const;
export type PlanCode = (typeof PLAN_CODES)[number];
export type PaidPlanCode = Exclude<PlanCode, 'free'>;
export const PAID_PLAN_CODES = PLAN_CODES.filter((p): p is PaidPlanCode => p !== 'free');

/**
 * Fair-use ceilings behind "Unlimited". They protect storage and infrastructure,
 * are enforced by the API and are shown on the pricing page.
 */
export const FAIR_USE = {
  /** Active (not deleted) projects per workspace on unlimited plans. */
  maxProjects: 1000,
  /** Server-generated export files per workspace per calendar month (UTC). */
  monthlyExports: 3000,
} as const;

export interface Entitlements {
  /** Active projects; null = unlimited, subject to FAIR_USE.maxProjects. */
  maxProjects: number | null;
  /** Workspace members including the owner. */
  maxMembers: number;
  view3d: boolean;
  csvExport: boolean;
  pdfExport: boolean;
  dxfExport: 'none' | 'limited' | 'full';
  /** DXF files per calendar month (UTC) when dxfExport is 'limited'; null otherwise. */
  dxfMonthlyLimit: number | null;
  nestingLevel: NestLevel;
  /** none; basic = sheet stock ledger; full = stock + offcuts + reservations. */
  inventory: 'none' | 'basic' | 'full';
  prioritySupport: boolean;
  /** Export files per calendar month (UTC); null = FAIR_USE.monthlyExports. */
  monthlyExports: number | null;
}

export interface PlanDefinition {
  code: PlanCode;
  name: string;
  tagline: string;
  /** Monthly price in paise (the full amount charged; includes 18% GST only when GST_REGISTERED). 0 for Free. */
  pricePaise: number;
  currency: 'INR';
  interval: 'month';
  displayOrder: number;
  entitlements: Entitlements;
}

export const PLANS: Record<PlanCode, PlanDefinition> = {
  free: {
    code: 'free', name: 'Free', tagline: 'Explore Panelura and design a cabinet.', pricePaise: 0, currency: 'INR', interval: 'month', displayOrder: 1,
    entitlements: { maxProjects: 1, maxMembers: 1, view3d: false, csvExport: false, pdfExport: false, dxfExport: 'none', dxfMonthlyLimit: null, nestingLevel: 'basic', inventory: 'none', prioritySupport: false, monthlyExports: 0 },
  },
  basic: {
    code: 'basic', name: 'Basic', tagline: 'For individual designers getting started.', pricePaise: 39_900, currency: 'INR', interval: 'month', displayOrder: 2,
    entitlements: { maxProjects: 3, maxMembers: 1, view3d: true, csvExport: true, pdfExport: true, dxfExport: 'none', dxfMonthlyLimit: null, nestingLevel: 'basic', inventory: 'none', prioritySupport: false, monthlyExports: null },
  },
  starter: {
    code: 'starter', name: 'Starter', tagline: 'For active designers and small businesses.', pricePaise: 99_900, currency: 'INR', interval: 'month', displayOrder: 3,
    entitlements: { maxProjects: 10, maxMembers: 1, view3d: true, csvExport: true, pdfExport: true, dxfExport: 'limited', dxfMonthlyLimit: 20, nestingLevel: 'standard', inventory: 'basic', prioritySupport: false, monthlyExports: null },
  },
  professional: {
    code: 'professional', name: 'Professional', tagline: 'For professional designers and manufacturers.', pricePaise: 249_900, currency: 'INR', interval: 'month', displayOrder: 4,
    entitlements: { maxProjects: null, maxMembers: 3, view3d: true, csvExport: true, pdfExport: true, dxfExport: 'full', dxfMonthlyLimit: null, nestingLevel: 'advanced', inventory: 'full', prioritySupport: true, monthlyExports: null },
  },
  workshop: {
    code: 'workshop', name: 'Workshop', tagline: 'For manufacturing workshops and growing teams.', pricePaise: 599_900, currency: 'INR', interval: 'month', displayOrder: 5,
    entitlements: { maxProjects: null, maxMembers: 10, view3d: true, csvExport: true, pdfExport: true, dxfExport: 'full', dxfMonthlyLimit: null, nestingLevel: 'advanced', inventory: 'full', prioritySupport: true, monthlyExports: null },
  },
};

export const PLAN_LIST: PlanDefinition[] = Object.values(PLANS).sort((a, b) => a.displayOrder - b.displayOrder);
export const isPaidPlan = (p: PlanCode): p is PaidPlanCode => p !== 'free';
export const planRank = (p: PlanCode) => PLANS[p].displayOrder;

const LEVEL_RANK: Record<NestLevel, number> = { basic: 0, standard: 1, advanced: 2 };
/** The requested nesting level, capped to what the plan allows. */
export function capNestLevel(requested: NestLevel | undefined, allowed: NestLevel): NestLevel {
  const r = requested ?? 'advanced';
  return LEVEL_RANK[r] <= LEVEL_RANK[allowed] ? r : allowed;
}

/** Effective project ceiling, with fair use applied to unlimited plans. */
export const projectCeiling = (e: Entitlements) => e.maxProjects ?? FAIR_USE.maxProjects;
export const exportCeiling = (e: Entitlements) => e.monthlyExports ?? FAIR_USE.monthlyExports;

/**
 * Whether the business is GST-registered. An unregistered supplier must not
 * collect or show GST, so while this is false prices, invoices and emails carry
 * no GST and invoices record taxPaise = 0. Flip to true only after registration
 * (and add the GSTIN to invoices).
 */
export const GST_REGISTERED = false;

/** GST share of a GST-inclusive amount at 18%, in paise. */
export const gstOfInclusive = (amountPaise: number) => Math.round((amountPaise * 18) / 118);

/** Tax to record on an invoice for a charged amount: the GST share when registered, else 0. */
export const invoiceTaxPaise = (amountPaise: number) => (GST_REGISTERED ? gstOfInclusive(amountPaise) : 0);
