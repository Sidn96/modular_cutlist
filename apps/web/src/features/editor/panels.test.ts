import { describe, expect, it } from 'vitest';
import { whatsAppShareUrl } from './panels';

describe('whatsAppShareUrl', () => {
  it('builds a wa.me link with the project name and the share URL, fully encoded', () => {
    const u = new URL(whatsAppShareUrl('Kitchen & wardrobe', 'https://app.panelura.com/s/abc?x=1'));
    expect(u.origin).toBe('https://wa.me');
    expect(u.searchParams.get('text')).toBe('Kitchen & wardrobe: cut list, sheet layouts and costs (view only)\nhttps://app.panelura.com/s/abc?x=1');
  });
});
