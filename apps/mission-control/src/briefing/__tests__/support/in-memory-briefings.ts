import type { BriefingRun } from '#src/briefing/contracts/briefings.ts';
import type { BriefingOwner } from '#src/briefing/contracts/briefing-owner.ts';
import type {
  BriefingRepository,
  NewBriefingRun,
} from '#src/briefing/repositories/briefings/briefing-repository.ts';

const microUsdPerUsd = 1_000_000;

/** A run kept with the person it belongs to and its cost in micro-USD. */
export interface StoredBriefing {
  userId: string | null;
  workspaceId: string;
  startedAt: Date;
  costMicroUsd: number;
  run: BriefingRun;
}

/** Holds runs in an array tests can read and backdate. */
export class InMemoryBriefingRepository implements BriefingRepository {
  readonly briefings: StoredBriefing[] = [];
  private nextId = 1;

  async record(run: NewBriefingRun): Promise<BriefingRun> {
    const stored: BriefingRun = {
      id: `00000000-0000-4000-8000-${String(this.nextId++).padStart(12, '0')}`,
      trigger: run.trigger,
      status: run.status,
      startedAt: run.startedAt.toISOString(),
      finishedAt: run.finishedAt.toISOString(),
      snapshotAt: run.snapshotAt?.toISOString() ?? null,
      model: run.model,
      tokens: run.tokens,
      costUsd: run.costMicroUsd / microUsdPerUsd,
      prices: run.prices,
      sourceCounts: run.sourceCounts,
      sections: run.sections,
      paragraphs: run.paragraphs,
      unknownRefs: run.unknownRefs,
      error: run.error,
      failureReason: run.failureReason,
    };
    this.briefings.push({
      userId: run.userId,
      workspaceId: run.workspaceId,
      startedAt: run.startedAt,
      costMicroUsd: run.costMicroUsd,
      run: stored,
    });
    return stored;
  }

  /** Leaves the person's runs in place with no owner, as deleting the person does. */
  removePerson(props: { userId: string }): void {
    for (const stored of this.briefings) {
      if (stored.userId === props.userId) stored.userId = null;
    }
  }

  async latestSucceeded(props: BriefingOwner): Promise<BriefingRun | null> {
    const [latest] = (await this.history({ ...props, limit: 1000 })).filter(
      ({ status }) => status === 'succeeded',
    );
    return latest ?? null;
  }

  async latestRun(props: BriefingOwner): Promise<BriefingRun | null> {
    const [latest] = await this.history({ ...props, limit: 1 });
    return latest ?? null;
  }

  async history(
    props: BriefingOwner & { limit: number },
  ): Promise<BriefingRun[]> {
    return this.briefings
      .filter(
        ({ userId, workspaceId }) =>
          userId === props.userId && workspaceId === props.workspaceId,
      )
      .toSorted(
        (left, right) =>
          right.startedAt.getTime() - left.startedAt.getTime() ||
          right.run.id.localeCompare(left.run.id),
      )
      .slice(0, props.limit)
      .map(({ run }) => run);
  }

  async spentSince(props: {
    since: Date;
    workspaceId: string;
  }): Promise<number> {
    return this.startedIn(props).reduce(
      (total, { costMicroUsd }) => total + costMicroUsd,
      0,
    );
  }

  async runsSince(props: {
    since: Date;
    workspaceId: string;
  }): Promise<number> {
    return this.startedIn(props).filter(
      ({ run }) => run.status !== 'skipped_over_budget',
    ).length;
  }

  async deleteStartedBefore(props: { cutoff: Date }): Promise<number> {
    const kept = this.briefings.filter(
      ({ startedAt }) => startedAt >= props.cutoff,
    );
    const deleted = this.briefings.length - kept.length;
    this.briefings.splice(0, this.briefings.length, ...kept);
    return deleted;
  }

  private startedIn(props: {
    since: Date;
    workspaceId: string;
  }): StoredBriefing[] {
    return this.briefings.filter(
      ({ workspaceId, startedAt }) =>
        workspaceId === props.workspaceId && startedAt >= props.since,
    );
  }
}
