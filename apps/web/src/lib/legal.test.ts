import { describe, expect, it } from 'vitest';
import { LEGAL, missingLegalDetails, orPending } from './legal';

describe('legal details', () => {
  it('lists every required detail that is missing, so drafts are never shown as final', () => {
    const empty = { ...LEGAL, entityName: '', address: '', jurisdictionCity: '', grievanceOfficer: '' };
    expect(missingLegalDetails(empty)).toEqual(['business name', 'registered address', 'jurisdiction city', 'grievance officer']);
    expect(missingLegalDetails({ ...empty, entityName: 'X', address: 'Y', jurisdictionCity: 'Z', grievanceOfficer: 'W' })).toEqual([]);
  });

  it('marks missing values visibly', () => {
    expect(orPending('', 'registered address')).toBe('[registered address to be added]');
    expect(orPending('Pune', 'city')).toBe('Pune');
  });

  it('defaults support email to the Panelura domain', () => {
    expect(LEGAL.supportEmail).toMatch(/@panelura\.com$/);
  });
});
