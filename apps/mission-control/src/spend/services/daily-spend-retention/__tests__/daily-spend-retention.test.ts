import { describe, expect, it } from 'vitest';

import { FixedOwnerTimeZone } from '#src/spend/__tests__/support/fixed-owner-time-zone.ts';
import { DailySpendRetention } from '#src/spend/services/daily-spend-retention/daily-spend-retention.ts';

class NotRegistered extends Error {
  override name = 'NotRegistered';
}

class Retentions {
  static over(props: { cutoffs: Date[]; timeZone?: string }) {
    return new DailySpendRetention({
      spend: {
        async deleteSpentBefore({ cutoff }) {
          props.cutoffs.push(cutoff);
          return 3;
        },
      },
      ownerTimeZone: new FixedOwnerTimeZone({
        timeZone: props.timeZone ?? 'UTC',
      }),
      workflowName: 'testSpendRetention',
      stepName: 'testSpendPrune',
      scheduleName: 'test-spend-retention-daily',
      spendLabel: 'test spend rows',
      notRegistered: () => new NotRegistered(),
    });
  }
}

describe('DailySpendRetention', () => {
  it('prunes before the start of the previous budget month and says how many rows went', async () => {
    const cutoffs: Date[] = [];

    await expect(
      Retentions.over({ cutoffs }).prune({
        now: new Date('2026-11-30T04:00:00Z'),
      }),
    ).resolves.toBe(3);
    expect(cutoffs).toEqual([new Date('2026-10-01T00:00:00Z')]);
  });

  it('crosses the year boundary', async () => {
    const cutoffs: Date[] = [];

    await Retentions.over({ cutoffs }).prune({
      now: new Date('2027-01-02T04:00:00Z'),
    });

    expect(cutoffs).toEqual([new Date('2026-12-01T00:00:00Z')]);
  });

  it('starts months at local midnight in the owner’s zone', async () => {
    const cutoffs: Date[] = [];

    await Retentions.over({ cutoffs, timeZone: 'America/New_York' }).prune({
      now: new Date('2026-11-15T04:00:00Z'),
    });

    expect(cutoffs).toEqual([new Date('2026-10-01T04:00:00Z')]);
  });

  it('refuses to schedule before its workflow is registered, with the error it was given', async () => {
    await expect(Retentions.over({ cutoffs: [] }).activate()).rejects.toThrow(
      NotRegistered,
    );
  });
});
