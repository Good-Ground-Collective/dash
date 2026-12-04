import { describe, expect, it } from 'vitest';
import type { ReviewPicksBudgetReport } from '#lib/api/review-picks/review-picks-contracts.ts';
import { ReviewPicksSpendWording } from '#lib/review-picks/review-picks-spend-wording.ts';

class Reports {
  static of(
    overrides: {
      configured?: boolean;
      spentUsd?: number;
      stoppedBecause?: ReviewPicksBudgetReport['stoppedBecause'];
      month?: string;
    } = {},
  ): ReviewPicksBudgetReport {
    return {
      configured: overrides.configured ?? true,
      budget: {
        month: overrides.month ?? '2026-12',
        spentUsd: overrides.spentUsd ?? 2.5,
        capUsd: 10,
        reached: overrides.stoppedBecause === 'monthly_budget_used',
        resetsAt: new Date('2027-01-01T05:00:00Z'),
      },
      stoppedBecause: overrides.stoppedBecause ?? null,
    };
  }
}

describe('ReviewPicksSpendWording', () => {
  it('words spend against the cap', () => {
    expect(ReviewPicksSpendWording.spendReadout(Reports.of())).toBe(
      'Read these lines: $2.50 of $10 this month',
    );
  });

  it('words a fraction of a cent as under a cent', () => {
    expect(
      ReviewPicksSpendWording.spendReadout(Reports.of({ spentUsd: 0.004 })),
    ).toBe('Read these lines: under $0.01 of $10 this month');
  });

  it('says Off when picks are not configured', () => {
    const report = Reports.of({
      configured: false,
      spentUsd: 0,
      stoppedBecause: 'not_configured',
    });

    expect(ReviewPicksSpendWording.spendReadout(report)).toBe(
      'Read these lines: Off',
    );
    expect(ReviewPicksSpendWording.pausedNotice(report)).toBeNull();
  });

  it('words the paused state with the first day of the next month', () => {
    const used = Reports.of({ stoppedBecause: 'monthly_budget_used' });

    expect(ReviewPicksSpendWording.pausedNotice(used)).toBe(
      'Picks paused: budget, resets 1 January',
    );
    expect(
      ReviewPicksSpendWording.pausedNotice(
        Reports.of({ stoppedBecause: 'monthly_budget_used', month: '2026-11' }),
      ),
    ).toBe('Picks paused: budget, resets 1 December');
  });

  it('has no notice while picking runs', () => {
    expect(ReviewPicksSpendWording.pausedNotice(Reports.of())).toBeNull();
  });
});
