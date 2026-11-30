import { describe, expect, it } from 'vitest';
import { SessionSummary } from '#lib/summaries/session-summary.ts';

describe('SessionSummary.shown', () => {
  const summary = 'I traced the flake to a race in the sync loop and fixed it.';

  it('shows the one-line summary when the person has summaries on', () => {
    expect(
      SessionSummary.shown({
        summary,
        shortSummary: 'Fixed the flaky sync test.',
        enabled: true,
      }),
    ).toBe('Fixed the flaky sync test.');
  });

  it('shows the agent’s own words while summaries are off', () => {
    expect(
      SessionSummary.shown({
        summary,
        shortSummary: 'Fixed the flaky sync test.',
        enabled: false,
      }),
    ).toBe(summary);
  });

  it('shows the agent’s own words when no summary was written', () => {
    expect(
      SessionSummary.shown({ summary, shortSummary: null, enabled: true }),
    ).toBe(summary);
  });

  it('shows nothing when the agent said nothing', () => {
    expect(
      SessionSummary.shown({
        summary: null,
        shortSummary: null,
        enabled: true,
      }),
    ).toBeNull();
  });
});
