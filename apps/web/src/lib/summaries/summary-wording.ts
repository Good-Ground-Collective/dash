import type {
  SummaryBudget,
  SummarySettings,
} from '#lib/api/summaries/summary-settings-contracts.ts';

const money = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
});

const wholeOrCents = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 0,
});

/** How Settings words session summaries: the budget's standing and why summaries stopped. */
export class SummaryWording {
  /** “Summaries: $0.42 of $5 this month”, with a fraction of a cent shown as under a cent. */
  static spendReadout(budget: SummaryBudget): string {
    const spent =
      budget.spentUsd > 0 && budget.spentUsd < 0.01
        ? 'under $0.01'
        : money.format(budget.spentUsd);
    return `Summaries: ${spent} of ${wholeOrCents.format(budget.capUsd)} this month`;
  }

  /** Why a person who turned summaries on isn't getting them, or `null` while they are being written. */
  static stoppedNotice(settings: SummarySettings): string | null {
    if (settings.stoppedBecause === 'not_configured') {
      return 'Summaries need an OpenAI key, and this Dash has none, so sessions show what the agent said.';
    }
    if (settings.stoppedBecause === 'monthly_budget_used') {
      return `The ${wholeOrCents.format(settings.budget.capUsd)} summaries budget for the month is used up. Summaries start again in ${SummaryWording.nextMonth(settings.budget.month)}; until then sessions show what the agent said.`;
    }
    return null;
  }

  static unavailable(): string {
    return 'Summary settings could not be loaded. Try again in a moment.';
  }

  /** The name of the month after `month` (`YYYY-MM`). */
  static nextMonth(month: string): string {
    const [year = 0, number = 1] = month.split('-').map(Number);
    return new Intl.DateTimeFormat('en-US', {
      month: 'long',
      timeZone: 'UTC',
    }).format(new Date(Date.UTC(year, number, 1)));
  }
}
