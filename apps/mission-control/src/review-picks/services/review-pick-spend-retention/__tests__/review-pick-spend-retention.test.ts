import { describe, expect, it } from 'vitest';

import { adaId } from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { InMemoryReviewPickSpend } from '#src/review-picks/__tests__/support/in-memory-review-pick-spend.ts';
import { ReviewPickRetentionNotRegisteredError } from '#src/review-picks/errors.ts';
import { DbosReviewPickSpendRetention } from '#src/review-picks/services/review-pick-spend-retention/review-pick-spend-retention.ts';
import { FixedOwnerTimeZone } from '#src/spend/__tests__/support/fixed-owner-time-zone.ts';

const tokens = { input: 1, cachedInput: 0, output: 1, reasoning: 0 };

class Stored {
  static async spend(spentAt: string[]) {
    const spend = new InMemoryReviewPickSpend();
    for (const at of spentAt) {
      await spend.record({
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
      ownerTimeZone: new FixedOwnerTimeZone({ timeZone }),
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

  it('starts months at local midnight in the owner’s zone', async () => {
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

    await expect(spend.spentSince({ since })).resolves.toBe(20);
  });

  it('refuses to schedule before its workflow is registered', async () => {
    await expect(
      Stored.retention(new InMemoryReviewPickSpend()).activate(),
    ).rejects.toThrow(ReviewPickRetentionNotRegisteredError);
  });
});
