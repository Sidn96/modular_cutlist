/**
 * Business details shown on the legal pages. They are public, not secrets,
 * and come from build-time env (VITE_*) so each deployment states its own
 * operator. Nothing here is invented: missing values keep the pages marked
 * as drafts until the operator fills them in.
 */
const env = (k: string): string => ((import.meta.env as Record<string, string | undefined>)[k] ?? '').trim();

export const LEGAL = {
  /** Registered business or proprietor name, e.g. "A. Person, trading as Panelura". */
  entityName: env('VITE_LEGAL_ENTITY_NAME'),
  address: env('VITE_LEGAL_ADDRESS'),
  /** City whose courts have jurisdiction (usually the registered address city). */
  jurisdictionCity: env('VITE_LEGAL_JURISDICTION_CITY'),
  grievanceOfficer: env('VITE_LEGAL_GRIEVANCE_OFFICER'),
  phone: env('VITE_LEGAL_PHONE'),
  supportEmail: env('VITE_SUPPORT_EMAIL') || 'support@panelura.com',
  privacyEmail: env('VITE_PRIVACY_EMAIL') || env('VITE_SUPPORT_EMAIL') || 'support@panelura.com',
  lastUpdated: env('VITE_LEGAL_LAST_UPDATED') || '17 December 2026',
};

/** Which required details are still missing (empty = ready to publish). */
export function missingLegalDetails(l: typeof LEGAL = LEGAL): string[] {
  const missing: string[] = [];
  if (!l.entityName) missing.push('business name');
  if (!l.address) missing.push('registered address');
  if (!l.jurisdictionCity) missing.push('jurisdiction city');
  if (!l.grievanceOfficer) missing.push('grievance officer');
  return missing;
}

/** Shown in place of a missing value, so a draft never reads as complete. */
export const orPending = (v: string, what: string): string => v || `[${what} to be added]`;
