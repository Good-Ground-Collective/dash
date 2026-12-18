import { describe, expect, it } from 'vitest';

import { InMemoryObjectiveRecords } from '#src/objectives/__tests__/support/in-memory-objectives.ts';
import {
  adaId,
  fixedNow,
  graceId,
  ObjectivesFixtures,
  ownedId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { TrackerRecords } from '#src/objectives/services/tracker-records/tracker-records.ts';

describe('InMemoryObjectiveRecords placements', () => {
  it('lists only the epics, initiatives and placements of the owner’s read connections, and nothing for another person', async () => {
    const read = TrackerRecords.from(ObjectivesFixtures.snapshot());
    const records = new InMemoryObjectiveRecords().add({
      connectionId: ownedId,
      provider: 'github',
      installationId: '42',
      account: { login: 'acme', kind: 'organization' },
      connectedBy: adaId,
      suspended: false,
      lastAttemptedAt: null,
      rateLimitedUntil: null,
    });
    expect(await records.placementsFor({ connectedBy: adaId })).toEqual([]);

    await records.replace({
      connectionId: ownedId,
      records: read,
      truncated: false,
      droppedKeys: [],
      syncedAt: fixedNow,
    });

    const [placements] = await records.placementsFor({ connectedBy: adaId });
    expect(read.tickets).not.toEqual([]);
    expect(placements).toEqual({
      connectionId: ownedId,
      records: {
        initiatives: read.initiatives,
        epics: read.epics,
        placements: read.placements,
      },
    });
    expect(Object.keys(placements!.records).toSorted()).toEqual([
      'epics',
      'initiatives',
      'placements',
    ]);
    expect(await records.placementsFor({ connectedBy: graceId })).toEqual([]);
  });
});
