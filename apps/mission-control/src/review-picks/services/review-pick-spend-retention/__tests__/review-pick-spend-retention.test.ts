import { describe, expect, it } from 'vitest';

import { adaId } from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { InMemoryReviewPickSpend } from '#src/review-picks/__tests__/support/in-memory-review-pick-spend.ts';
import { ReviewPickRetentionNotRegisteredError } from '#src/review-picks/errors.ts';
import { DbosReviewPickSpendRetention } from '#src/review-picks/services/review-pick-spend-retention/review-pick-spend-retention.ts';
import { FixedWorkspaceTimeZones } from '#src/spend/__tests__/support/fixed-workspace-time-zones.ts';
import { WorkspacesADayApart } from '#src/spend/__tests__/support/retention-workspaces.ts';

const tokens = { input: 1, cachedInput: 0, output: 1, reasoning: 0 };

const workspaceId = WorkspacesADayApart.AHEAD;

class Stored {
  static async spend(spentAt: string[]) {
    const spend = new InMemoryReviewPickSpend();
    for (const at of spentAt) {
      await spend.record({
        workspaceId,
        userId: adaId,
        pullRequestNodeId: 'PR_1',
        headSha: 'abc123',
        model: null,
        tokens,
        costMicroUsd: 10,
        spentAt: new Date(at),
      });
    }
    return spend;
  }

  static times(spend: InMemoryReviewPickSpend): string[] {
    return spend.recorded.map(({ spentAt }) => spentAt.toISOString());
  }

  static retention(spend: InMemoryReviewPickSpend, timeZone = 'UTC') {
    return new DbosReviewPickSpendRetention({
      spend,
      workspaces: { ids: async () => [workspaceId] },
      workspaceTimeZones: new FixedWorkspaceTimeZones({ fallback: timeZone }),
    });
  }
}

describe('DbosReviewPickSpendRetention', () => {
  it('deletes spend before the start of the previous month and keeps the boundary', async () => {
    const spend = await Stored.spend([
      '2026-09-30T23:59:59Z',
      '2026-10-01T00:00:00Z',
      '2026-11-20T00:00:00Z',
    ]);

    await expect(
      Stored.retention(spend).prune({ now: new Date('2026-11-30T04:00:00Z') }),
    ).resolves.toBe(1);
    expect(Stored.times(spend)).toEqual([
      '2026-10-01T00:00:00.000Z',
      '2026-11-20T00:00:00.000Z',
    ]);
  });

  it('crosses the year boundary', async () => {
    const spend = await Stored.spend([
      '2026-11-30T23:59:59Z',
      '2026-12-01T00:00:00Z',
    ]);

    await expect(
      Stored.retention(spend).prune({ now: new Date('2027-01-02T04:00:00Z') }),
    ).resolves.toBe(1);
    expect(Stored.times(spend)).toEqual(['2026-12-01T00:00:00.000Z']);
  });

  it('starts months at local midnight in the workspace’s zone', async () => {
    const spend = await Stored.spend([
      '2026-10-01T03:59:59Z',
      '2026-10-01T04:00:00Z',
    ]);

    await expect(
      Stored.retention(spend, 'America/New_York').prune({
        now: new Date('2026-11-15T04:00:00Z'),
      }),
    ).resolves.toBe(1);
    expect(Stored.times(spend)).toEqual(['2026-10-01T04:00:00.000Z']);
  });

  it('leaves the current month’s budget spend unchanged', async () => {
    const spend = await Stored.spend([
      '2026-08-15T00:00:00Z',
      '2026-11-01T00:00:00Z',
      '2026-11-29T00:00:00Z',
    ]);
    const since = new Date('2026-11-01T00:00:00Z');

    await Stored.retention(spend).prune({
      now: new Date('2026-11-30T04:00:00Z'),
    });

    await expect(spend.spentSince({ workspaceId, since })).resolves.toBe(20);
  });

  it('refuses to schedule before its workflow is registered', async () => {
    await expect(
      Stored.retention(new InMemoryReviewPickSpend()).activate(),
    ).rejects.toThrow(ReviewPickRetentionNotRegisteredError);
  });
});

describe('DbosReviewPickSpendRetention across workspaces', () => {
  it('loses no row that still counts in either of two workspaces a day apart', async () => {
    const {
      AHEAD: ahead,
      BEHIND: behind,
      AHEAD_KEEPS_FROM: aheadKeepsFrom,
      BEHIND_KEEPS_FROM: behindKeepsFrom,
    } = WorkspacesADayApart;
    const spend = new InMemoryReviewPickSpend();
    for (const [index, [owner, spentAt]] of (
      [
        [ahead, new Date(aheadKeepsFrom.getTime() - 1)],
        [ahead, aheadKeepsFrom],
        [behind, new Date(behindKeepsFrom.getTime() - 1)],
        [behind, behindKeepsFrom],
        [behind, new Date('2026-10-15T00:00:00Z')],
      ] as const
    ).entries()) {
      await spend.record({
        workspaceId: owner,
        userId: adaId,
        pullRequestNodeId: `PR_${index}`,
        headSha: 'abc123',
        model: null,
        tokens,
        costMicroUsd: 10,
        spentAt,
      });
    }

    await expect(
      new DbosReviewPickSpendRetention({
        spend,
        ...WorkspacesADayApart.deployment(),
      }).prune({ now: WorkspacesADayApart.AT_THE_TURN }),
    ).resolves.toBe(2);
    expect(
      spend.recorded.map(({ workspaceId: owner, spentAt }) => [owner, spentAt]),
    ).toEqual([
      [ahead, aheadKeepsFrom],
      [behind, behindKeepsFrom],
      [behind, new Date('2026-10-15T00:00:00Z')],
    ]);
  });
});
