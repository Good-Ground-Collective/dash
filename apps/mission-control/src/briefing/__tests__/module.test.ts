import { describe, expect, it } from 'vitest';

import {
  briefedPersonId,
  BriefingWorld,
  syncedAt,
} from '#src/briefing/__tests__/support/briefing-world.ts';
import {
  fixedNow,
  ObjectivesFixtures,
  personalId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { TrackerRecords } from '#src/objectives/services/tracker-records/tracker-records.ts';

describe('SourcedBriefingSnapshot objectives across workspaces', () => {
  it('holds an objective two of the person’s workspaces read once', async () => {
    const world = await new BriefingWorld().storeObjectives();
    const elsewhere = '00000000-0000-4000-8000-0000000000b0';
    world.join(elsewhere);
    world.objectives.add(
      ObjectivesFixtures.target({
        connectionId: personalId,
        workspaceId: elsewhere,
        account: { login: 'beta', kind: 'organization' },
      }),
    );
    await world.objectives.replace({
      connectionId: personalId,
      records: TrackerRecords.from(ObjectivesFixtures.snapshot()),
      truncated: false,
      droppedKeys: [],
      syncedAt,
    });

    const digest = await world.snapshot().of({
      userId: briefedPersonId,
      now: fixedNow,
      previousBriefingAt: new Date('2026-11-24T00:00:00.000Z'),
    });

    expect(digest.counts.objectives).toBe(6);
    expect(digest.sinceLastBriefing.totals.ticketsClosed).toBe(1);
    expect(digest.sinceLastBriefing.changes.map(({ title }) => title)).toEqual([
      'Archive',
      'Epic E1',
    ]);
    expect(digest.connections.map(({ accountLogin }) => accountLogin)).toEqual([
      'acme',
      'beta',
    ]);
  });
});
