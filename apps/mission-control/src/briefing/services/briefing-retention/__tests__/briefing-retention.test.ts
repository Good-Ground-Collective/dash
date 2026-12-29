import { describe, expect, it } from 'vitest';

import {
  adaId,
  otherWorkspaceId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { BriefingRuns } from '#src/briefing/__tests__/support/briefing-runs.ts';
import { InMemoryBriefingRepository } from '#src/briefing/__tests__/support/in-memory-briefings.ts';
import { FixedWorkspaceTimeZones } from '#src/spend/__tests__/support/fixed-workspace-time-zones.ts';
import { BriefingNotRegisteredError } from '#src/briefing/errors.ts';
import { DbosBriefingRetention } from '#src/briefing/services/briefing-retention/briefing-retention.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

class Stored {
  static async briefings(startedAt: Record<string, Date>) {
    const briefings = new InMemoryBriefingRepository();
    for (const started of Object.values(startedAt)) {
      await briefings.record(BriefingRuns.succeeded({ startedAt: started }));
    }
    return briefings;
  }

  static starts(briefings: InMemoryBriefingRepository): string[] {
    return briefings.briefings.map(({ startedAt }) => startedAt.toISOString());
  }

  static retention(props: {
    briefings: InMemoryBriefingRepository;
    timeZone: string;
  }) {
    return Stored.retentionAcross({
      briefings: props.briefings,
      zones: { [foundingWorkspaceId]: props.timeZone },
    });
  }

  static retentionAcross(props: {
    briefings: InMemoryBriefingRepository;
    zones: Record<string, string>;
  }) {
    return new DbosBriefingRetention({
      briefings: props.briefings,
      workspaces: { ids: async () => Object.keys(props.zones) },
      workspaceTimeZones: new FixedWorkspaceTimeZones({ zones: props.zones }),
    });
  }
}

describe('DbosBriefingRetention', () => {
  it('deletes runs older than 30 days and keeps one exactly at the cutoff', async () => {
    const now = new Date('2026-11-05T04:00:00Z');
    const briefings = await Stored.briefings({
      old: new Date('2026-10-06T03:59:59Z'),
      edge: new Date('2026-10-06T04:00:00Z'),
      recent: new Date('2026-11-04T04:00:00Z'),
    });

    await expect(
      Stored.retention({ briefings, timeZone: 'UTC' }).prune({ now }),
    ).resolves.toBe(1);
    expect(Stored.starts(briefings)).toEqual([
      '2026-10-06T04:00:00.000Z',
      '2026-11-04T04:00:00.000Z',
    ]);
  });

  it('prunes at the start of the budget month when that is earlier than 30 days ago', async () => {
    const now = new Date('2026-12-31T04:00:00Z');
    const briefings = await Stored.briefings({
      lastMonth: new Date('2026-11-30T23:59:59Z'),
      monthStart: new Date('2026-12-01T00:00:00Z'),
      thirtyDaysAgo: new Date('2026-12-01T04:00:00Z'),
    });

    await expect(
      Stored.retention({ briefings, timeZone: 'UTC' }).prune({ now }),
    ).resolves.toBe(1);
    expect(Stored.starts(briefings)).toEqual([
      '2026-12-01T00:00:00.000Z',
      '2026-12-01T04:00:00.000Z',
    ]);
  });

  it('starts the month at midnight in the workspace’s zone, not UTC', async () => {
    const now = new Date('2026-12-31T12:00:00Z');
    const briefings = await Stored.briefings({
      beforeLocalMonth: new Date('2026-12-01T04:59:59Z'),
      atLocalMonth: new Date('2026-12-01T05:00:00Z'),
    });

    await expect(
      Stored.retention({ briefings, timeZone: 'America/New_York' }).prune({
        now,
      }),
    ).resolves.toBe(1);
    expect(Stored.starts(briefings)).toEqual(['2026-12-01T05:00:00.000Z']);
  });
});

describe('DbosBriefingRetention across workspaces', () => {
  it('keeps the rows of a workspace whose month started a day earlier than another’s', async () => {
    const briefings = await Stored.briefings({
      beforeTokyoMonth: new Date('2026-11-30T14:59:59Z'),
      atTokyoMonth: new Date('2026-11-30T15:00:00Z'),
    });

    await expect(
      Stored.retentionAcross({
        briefings,
        zones: {
          [foundingWorkspaceId]: 'UTC',
          [otherWorkspaceId]: 'Asia/Tokyo',
        },
      }).prune({ now: new Date('2026-12-31T04:00:00Z') }),
    ).resolves.toBe(1);
    expect(Stored.starts(briefings)).toEqual(['2026-11-30T15:00:00.000Z']);
  });

  it('cuts at 30 days ago when no workspace’s month started before then', async () => {
    const briefings = await Stored.briefings({
      old: new Date('2026-10-06T03:59:59Z'),
      edge: new Date('2026-10-06T04:00:00Z'),
    });

    await expect(
      Stored.retentionAcross({ briefings, zones: {} }).prune({
        now: new Date('2026-11-05T04:00:00Z'),
      }),
    ).resolves.toBe(1);
    expect(Stored.starts(briefings)).toEqual(['2026-10-06T04:00:00.000Z']);
  });
});

describe('DbosBriefingRetention edge cases', () => {
  it('deletes runs whose person was removed once they pass the cutoff', async () => {
    const briefings = await Stored.briefings({
      old: new Date('2026-10-06T03:59:59Z'),
      recent: new Date('2026-11-04T04:00:00Z'),
    });
    briefings.removePerson({ userId: adaId });

    await expect(
      Stored.retention({ briefings, timeZone: 'UTC' }).prune({
        now: new Date('2026-11-05T04:00:00Z'),
      }),
    ).resolves.toBe(1);
    expect(Stored.starts(briefings)).toEqual(['2026-11-04T04:00:00.000Z']);
  });

  it('prunes as if the workspace were in the fallback zone when its zone is not recognised', async () => {
    const briefings = await Stored.briefings({
      beforeLocalMonth: new Date('2026-12-01T04:59:59Z'),
      atLocalMonth: new Date('2026-12-01T05:00:00Z'),
    });

    await expect(
      Stored.retention({ briefings, timeZone: 'Not/AZone' }).prune({
        now: new Date('2026-12-31T12:00:00Z'),
      }),
    ).resolves.toBe(1);
    expect(Stored.starts(briefings)).toEqual(['2026-12-01T05:00:00.000Z']);
  });
});

describe('DbosBriefingRetention scheduling', () => {
  it('keeps everything when nothing is older than the cutoff', async () => {
    const briefings = await Stored.briefings({
      recent: new Date('2026-11-04T04:00:00Z'),
    });

    await expect(
      Stored.retention({ briefings, timeZone: 'UTC' }).prune({
        now: new Date('2026-11-05T04:00:00Z'),
      }),
    ).resolves.toBe(0);
    expect(briefings.briefings).toHaveLength(1);
  });

  it('refuses to schedule before its workflow is registered', async () => {
    const briefings = await Stored.briefings({});

    await expect(
      Stored.retention({ briefings, timeZone: 'UTC' }).activate(),
    ).rejects.toThrow(BriefingNotRegisteredError);
  });
});
