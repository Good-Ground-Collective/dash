import { describe, expect, it } from 'vitest';
import type { SummarySettings } from '#lib/api/summaries/summary-settings-contracts.ts';
import { SummaryWording } from '#lib/summaries/summary-wording.ts';

const settings: SummarySettings = {
  configured: true,
  enabled: true,
  budget: { month: '2026-11', spentUsd: 0.42, capUsd: 5, reached: false },
  stoppedBecause: null,
};

describe('SummaryWording.spendReadout', () => {
  it('shows cents spent against a whole-dollar cap', () => {
    expect(SummaryWording.spendReadout(settings.budget)).toBe(
      'Summaries: $0.42 of $5 this month',
    );
  });

  it('does not round a fraction of a cent down to nothing', () => {
    expect(
      SummaryWording.spendReadout({ ...settings.budget, spentUsd: 0.004 }),
    ).toBe('Summaries: under $0.01 of $5 this month');
  });
});

describe('SummaryWording.stoppedNotice', () => {
  it('says nothing while summaries are being written', () => {
    expect(SummaryWording.stoppedNotice(settings)).toBeNull();
  });

  it('says the month’s budget is used up and when summaries start again', () => {
    expect(
      SummaryWording.stoppedNotice({
        ...settings,
        budget: { ...settings.budget, spentUsd: 4.9997, reached: true },
        stoppedBecause: 'monthly_budget_used',
      }),
    ).toBe(
      'The $5 summaries budget for the month is used up. Summaries start again in December; until then sessions show what the agent said.',
    );
  });

  it('rolls December over into January', () => {
    expect(SummaryWording.nextMonth('2026-12')).toBe('January');
  });

  it('says this Dash has no OpenAI key', () => {
    expect(
      SummaryWording.stoppedNotice({
        ...settings,
        configured: false,
        stoppedBecause: 'not_configured',
      }),
    ).toContain('OpenAI key');
  });
});
