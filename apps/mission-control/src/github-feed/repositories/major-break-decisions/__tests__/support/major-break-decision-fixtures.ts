import {
  adaId,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubRecordsDatabase } from '#src/github-feed/__tests__/support/github-records-database.ts';
import type { MajorBreakDecision } from '#src/github-feed/contracts/major-break-decision/major-break-decision.ts';
import { DrizzleMajorBreakDecisionRepository } from '#src/github-feed/repositories/major-break-decisions/major-break-decision-repository.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

export const raised: MajorBreakDecision = {
  repository: 'acme/app',
  workflow: 'ci',
  branch: 'main',
  runNumber: 9,
  runUrl: 'https://github.com/acme/app/actions/runs/9',
  ranAt: new Date('2026-12-04T09:00:00.000Z'),
  outcome: 'raised',
  reason: 'rule',
  rule: { repository: 'acme-*', pattern: 'ci' },
};

export const turnedAway: MajorBreakDecision = {
  ...raised,
  workflow: 'lint',
  outcome: 'not_raised',
  reason: 'no_rule',
  rule: null,
};

export const asAda = { workspaceId: foundingWorkspaceId, userId: adaId };

export class MajorBreakDecisionFixtures {
  /** Ada's read of her owned connection, deciding `decisions` at `decidedAt`, then retention. */
  static async adaRecord(
    store: GithubRecordsDatabase | undefined,
    decisions: readonly MajorBreakDecision[],
    decidedAt: Date,
  ): Promise<void> {
    const repository = MajorBreakDecisionFixtures.current(store);
    await repository.record({
      workspaceId: foundingWorkspaceId,
      userId: adaId,
      connectionId: ownedId,
      decisions,
      decidedAt,
    });
    await repository.pruneExpired({ userId: adaId, decidedAt });
  }

  static current(
    store: GithubRecordsDatabase | undefined,
  ): DrizzleMajorBreakDecisionRepository {
    return new DrizzleMajorBreakDecisionRepository({
      database: GithubRecordsDatabase.required(store).database,
    });
  }
}
