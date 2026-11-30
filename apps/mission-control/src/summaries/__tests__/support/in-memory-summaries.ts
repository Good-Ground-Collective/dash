import type {
  NewSummarySpend,
  SummarySpendRepository,
} from '#src/summaries/repositories/summary-spend/summary-spend-repository.ts';
import type { SummarySettingsRepository } from '#src/summaries/repositories/summary-settings/summary-settings-repository.ts';

/** Each person's summary choice in memory. */
export class InMemorySummarySettings implements SummarySettingsRepository {
  private readonly choices = new Map<string, boolean>();

  async enabled(props: { userId: string }): Promise<boolean> {
    return this.choices.get(props.userId) ?? false;
  }

  async setEnabled(props: { userId: string; enabled: boolean }): Promise<void> {
    this.choices.set(props.userId, props.enabled);
  }
}

/** Summary spend in memory. */
export class InMemorySummarySpend implements SummarySpendRepository {
  recorded: NewSummarySpend[] = [];

  async record(spend: NewSummarySpend): Promise<void> {
    this.recorded.push(spend);
  }

  async spentSince(props: { since: Date }): Promise<number> {
    return this.recorded
      .filter(({ spentAt }) => spentAt >= props.since)
      .reduce((total, { costMicroUsd }) => total + costMicroUsd, 0);
  }

  async deleteSpentBefore(props: { cutoff: Date }): Promise<number> {
    const before = this.recorded.length;
    this.recorded = this.recorded.filter(
      ({ spentAt }) => spentAt >= props.cutoff,
    );
    return before - this.recorded.length;
  }
}
