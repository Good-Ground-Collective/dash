import { RecordedSpend } from '#src/spend/__tests__/support/recorded-spend.ts';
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

  async spentSince(props: {
    since: Date;
    workspaceId: string;
  }): Promise<number> {
    return RecordedSpend.total(
      this.recorded.filter(
        ({ workspaceId }) => workspaceId === props.workspaceId,
      ),
      props.since,
    );
  }

  async spentAcrossWorkspaces(props: { since: Date }): Promise<number> {
    return RecordedSpend.total(this.recorded, props.since);
  }

  async deleteSpentBefore(props: {
    workspaceId: string;
    cutoff: Date;
  }): Promise<number> {
    const before = this.recorded.length;
    this.recorded = this.recorded.filter(
      ({ workspaceId, spentAt }) =>
        workspaceId !== props.workspaceId || spentAt >= props.cutoff,
    );
    return before - this.recorded.length;
  }
}
