import { describe, expect, it } from 'vitest';
import { verificationMessage } from './VerifyBanner';

const at = '2026-12-17T10:00:00.000Z';

describe('verification banner wording', () => {
  it('never claims an email was sent when sending failed or no provider is configured', () => {
    const failed = verificationMessage('a@b.in', { status: 'failed', at, devOnly: false }).text;
    expect(failed).toContain('could not send');
    expect(failed).not.toMatch(/we sent you/i);
    const dev = verificationMessage('a@b.in', { status: 'logged', at, devOnly: true }).text;
    expect(dev).toContain('not configured');
    expect(dev).toContain('not emailed');
    expect(verificationMessage('a@b.in', null).text).toContain('no confirmation email has been sent');
  });

  it('distinguishes provider acceptance from delivery and bounces', () => {
    expect(verificationMessage('a@b.in', { status: 'accepted', at, devOnly: false }).text).toContain('accepted');
    expect(verificationMessage('a@b.in', { status: 'delivered', at, devOnly: false }).text).toContain('delivered to the mail server');
    expect(verificationMessage('a@b.in', { status: 'bounced', at, devOnly: false }).tone).toBe('danger');
  });
});
