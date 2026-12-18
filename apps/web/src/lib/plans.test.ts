import { describe, expect, it } from 'vitest';
import { PLANS } from '@panelura/contracts';
import { featureLines, gstNote, planHighlights, priceLabel } from './plans';

describe('plan display', () => {
  it('shows the official prices', () => {
    expect(['free', 'basic', 'starter', 'professional', 'workshop'].map((c) => priceLabel(PLANS[c as keyof typeof PLANS]))).toEqual(['₹0', '₹399', '₹999', '₹2,499', '₹5,999']);
  });
  it('states limits with real numbers, including fair use behind "unlimited"', () => {
    expect(featureLines(PLANS.free.entitlements)).toEqual(expect.arrayContaining(['1 project', 'Cut list and sheet layouts', 'Basic nesting (1 strategy)']));
    expect(featureLines(PLANS.starter.entitlements)).toContain('DXF exports (20 / month)');
    expect(featureLines(PLANS.professional.entitlements)[0]).toContain('fair use: 1,000');
    expect(featureLines(PLANS.workshop.entitlements)).toContain('10 team members');
  });
  it('never lists a missing feature as a "No …" line', () => {
    for (const p of Object.values(PLANS)) for (const l of featureLines(p.entitlements)) expect(l).not.toMatch(/^No |\(no /i);
  });
  it('cards list only what each plan adds over the one before', () => {
    expect(planHighlights(PLANS.free).intro).toBeNull();
    expect(planHighlights(PLANS.basic, PLANS.free)).toEqual({ intro: 'Everything in Free, plus:', lines: ['3 projects', '3D visualization', 'PDF and CSV exports'] });
    expect(planHighlights(PLANS.starter, PLANS.basic).lines).toEqual(['10 projects', 'Optimized nesting (6 strategies)', 'DXF exports (20 / month)', 'Sheet stock inventory']);
    expect(planHighlights(PLANS.workshop, PLANS.professional).lines).toEqual(['10 team members']);
  });
  it('does not claim GST while the business is not GST-registered', () => {
    expect(gstNote(PLANS.basic)).toBe('Billed monthly, cancel any time');
    expect(gstNote(PLANS.free)).toBe('No card needed');
  });
});
