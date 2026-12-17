import { describe, expect, it } from 'vitest';
import { PLANS } from '@panelura/contracts';
import { featureLines, gstNote, priceLabel } from './plans';

describe('plan display', () => {
  it('shows the official prices', () => {
    expect(['free', 'basic', 'starter', 'professional', 'workshop'].map((c) => priceLabel(PLANS[c as keyof typeof PLANS]))).toEqual(['₹0', '₹399', '₹999', '₹2,499', '₹5,999']);
  });
  it('states limits with real numbers, including fair use behind "unlimited"', () => {
    expect(featureLines(PLANS.free.entitlements)).toEqual(expect.arrayContaining(['1 project', 'Cut list and sheet layouts (no 3D)', 'No file exports', 'No DXF export']));
    expect(featureLines(PLANS.starter.entitlements)).toContain('DXF exports (20 / month)');
    expect(featureLines(PLANS.professional.entitlements)[0]).toContain('fair use: 1,000');
    expect(featureLines(PLANS.workshop.entitlements)).toContain('10 team members');
  });
  it('shows the GST included in each paid price', () => {
    expect(gstNote(PLANS.basic)).toBe('incl. ₹60.86 GST (18%)');
    expect(gstNote(PLANS.free)).toBe('No card needed');
  });
});
