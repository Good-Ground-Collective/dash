import { describe, expect, it, vi } from 'vitest';
import { BrowserSummaryPreferenceSvelte } from '#lib/summaries/browser-summary-preference.svelte.ts';

const settings = {
  configured: true,
  enabled: true,
  budget: { month: '2026-11', spentUsd: 0, capUsd: 5, reached: false },
  stoppedBecause: null,
};

describe('BrowserSummaryPreferenceSvelte', () => {
  it('starts off, so pages show what the agent said', () => {
    expect(new BrowserSummaryPreferenceSvelte().enabled).toBe(false);
  });

  it('takes the choice Mission Control holds', async () => {
    const preference = new BrowserSummaryPreferenceSvelte();

    await preference.refresh({ read: async () => settings });

    expect(preference.enabled).toBe(true);
  });

  it('keeps what it had when Mission Control cannot answer', async () => {
    const preference = new BrowserSummaryPreferenceSvelte();
    preference.set(true);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await preference.refresh({
      read: vi.fn().mockRejectedValue(new Error('down')),
    });

    expect(preference.enabled).toBe(true);
  });
});
