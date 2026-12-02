import type {
  FilteredMention,
  MentionBudget,
  MentionClassificationReport,
} from '#lib/api/mentions/mention-contracts.ts';

const money = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
});

const wholeOrCents = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 0,
});

const decidedFormat = new Intl.DateTimeFormat('en', {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

/** How Settings words the classifier's work on mentions: the budget's standing, why mentions stopped being judged, and each verdict. */
export class MentionWording {
  /** “Mentions: $0.42 of $5 this month”, with a fraction of a cent shown as under a cent. */
  static spendReadout(budget: MentionBudget): string {
    const spent =
      budget.spentUsd > 0 && budget.spentUsd < 0.01
        ? 'under $0.01'
        : money.format(budget.spentUsd);
    return `Mentions: ${spent} of ${wholeOrCents.format(budget.capUsd)} this month`;
  }

  static spendEstimateNote(): string {
    return 'Dash’s own estimate from input tokens and the configured prices, not the amount billed. OpenAI’s Decisions API charges input tokens only.';
  }

  /** Why mentions are being shown without being judged, or `null` while they are judged. */
  static stoppedNotice(report: MentionClassificationReport): string | null {
    if (report.stoppedBecause === 'not_configured') {
      return 'Mentions are judged with OpenAI, and this Dash has no key, so every mention that names you is shown.';
    }
    if (report.stoppedBecause === 'monthly_budget_used') {
      return `The ${wholeOrCents.format(report.budget.capUsd)} mentions budget for the month is used up. Mentions that name you are shown without being checked until ${MentionWording.nextMonth(report.budget.month)}.`;
    }
    return null;
  }

  /** The link out to the mention on its provider, as Needs you and Settings both word it. */
  static link(provider: string): 'Open in Jira' | 'Open on GitHub' {
    return provider === 'jira' ? 'Open in Jira' : 'Open on GitHub';
  }

  static unavailable(): string {
    return 'Mentions could not be loaded. Try again in a moment.';
  }

  /** What the classifier made of the mention, in a line. */
  static verdict(mention: FilteredMention): string {
    const { verdict } = mention;
    if (verdict.outcome === 'unclassified') {
      return `Shown without being judged: ${MentionWording.fallback(verdict.fallbackReason)}`;
    }
    const percent = Math.round((verdict.actionableProbability ?? 0) * 100);
    const urgency = verdict.urgency ?? 0;
    return `${String(percent)}% likely to need you · urgency ${String(urgency)} of 5 · ${verdict.model ?? 'unknown model'} · ${decidedFormat.format(verdict.decidedAt)}`;
  }

  /** Whether Needs you holds the mention, with the person's choice when they made one. */
  static status(mention: FilteredMention): string {
    if (mention.override === 'show') return 'Shown by you';
    if (mention.override === 'hide') return 'Hidden by you';
    return mention.shown ? 'Shown' : 'Hidden';
  }

  /** The button that overrules the current state: a hidden mention can be shown anyway, a shown one hidden. */
  static action(mention: FilteredMention): {
    label: 'Show anyway' | 'Hide';
    decision: 'show' | 'hide';
  } {
    return mention.shown
      ? { label: 'Hide', decision: 'hide' }
      : { label: 'Show anyway', decision: 'show' };
  }

  /** The name of the month after `month` (`YYYY-MM`). */
  static nextMonth(month: string): string {
    const [year = 0, number = 1] = month.split('-').map(Number);
    return new Intl.DateTimeFormat('en-US', {
      month: 'long',
      timeZone: 'UTC',
    }).format(new Date(Date.UTC(year, number, 1)));
  }

  private static fallback(
    reason: FilteredMention['verdict']['fallbackReason'],
  ): string {
    if (reason === 'not_configured') return 'no OpenAI key.';
    if (reason === 'budget_reached') return 'the monthly budget was used up.';
    return 'the model call failed, and Dash will try again.';
  }
}
