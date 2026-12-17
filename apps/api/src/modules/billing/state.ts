import type { PlanCode, SubscriptionStatus } from '@prisma/client';
import type { ProviderSubStatus } from './provider.js';

/** Razorpay status -> Panelura status. "pending" (renewal charge failed, retrying) is PAST_DUE. */
export const STATUS_FROM_PROVIDER: Record<ProviderSubStatus, SubscriptionStatus> = {
  created: 'created',
  authenticated: 'authenticated',
  active: 'active',
  pending: 'past_due',
  halted: 'halted',
  paused: 'paused',
  cancelled: 'cancelled',
  completed: 'expired',
  expired: 'expired',
};

/**
 * Allowed transitions for one provider subscription. Anything else is ignored (and
 * logged), which also protects against out-of-order or replayed events.
 * cancelled and expired are terminal.
 */
export const TRANSITIONS: Record<SubscriptionStatus, readonly SubscriptionStatus[]> = {
  created: ['authenticated', 'active', 'cancelled', 'expired'],
  authenticated: ['active', 'cancelled', 'expired'],
  active: ['active', 'past_due', 'halted', 'paused', 'cancelled', 'expired'],
  past_due: ['active', 'past_due', 'halted', 'paused', 'cancelled', 'expired'],
  halted: ['active', 'cancelled', 'expired'],
  paused: ['active', 'cancelled', 'expired'],
  cancelled: [],
  expired: [],
};

export const canTransition = (from: SubscriptionStatus, to: SubscriptionStatus) => from === to || TRANSITIONS[from].includes(to);

/**
 * Entitlements by state: the paid plan applies while ACTIVE and during the PAST_DUE grace
 * period (Razorpay is retrying the charge). Every other state gets Free.
 * Free workspaces have plan=free/status=active.
 */
export function effectivePlan(plan: PlanCode, status: SubscriptionStatus): PlanCode {
  return status === 'active' || status === 'past_due' ? plan : 'free';
}

/** A provider subscription that is still running or recoverable. */
export const isLive = (s: SubscriptionStatus) => ['created', 'authenticated', 'active', 'past_due', 'halted', 'paused'].includes(s);
