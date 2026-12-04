import type { ReviewPicksBudgetReport } from '#lib/api/review-picks/review-picks-contracts.ts';

const money = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
});

const wholeOrCents = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 0,
});

/** How Settings, Spend words the budget for Read these lines. */
export class ReviewPicksSpendWording {
  /** “Read these lines: $2.50 of $10 this month”, or “Read these lines: Off” without a key. A fraction of a cent reads as under a cent. */
  static spendReadout(report: ReviewPicksBudgetReport): string {
    if (!report.configured) {
      return 'Read these lines: Off';
    }
    const { budget } = report;
    const spent =
      budget.spentUsd > 0 && budget.spentUsd < 0.01
        ? 'under $0.01'
        : money.format(budget.spentUsd);
    return `Read these lines: ${spent} of ${wholeOrCents.format(budget.capUsd)} this month`;
  }

  /** The paused state with the first day of the next budget month, or `null` while picking runs or is off. */
  static pausedNotice(report: ReviewPicksBudgetReport): string | null {
    if (report.stoppedBecause !== 'monthly_budget_used') {
      return null;
    }
    return `Picks paused: budget, resets ${ReviewPicksSpendWording.nextMonthStart(report.budget.month)}`;
  }

  static spendEstimateNote(): string {
    return 'Dash’s own estimate from token usage and the configured prices, not the amount billed.';
  }

  static unavailable(): string {
    return 'Read these lines spend could not be loaded. Try again in a moment.';
  }

  /** “1 January” for the month after `month` (`YYYY-MM`), as the Read these lines panel words a reset. */
  private static nextMonthStart(month: string): string {
    const [year = 0, number = 1] = month.split('-').map(Number);
    const name = new Intl.DateTimeFormat('en-GB', {
      month: 'long',
      timeZone: 'UTC',
    }).format(new Date(Date.UTC(year, number, 1)));
    return `1 ${name}`;
  }
}
