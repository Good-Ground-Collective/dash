import type { Ticket } from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import { InMemoryViewerTimeZones } from '#src/objectives/__tests__/support/attention/in-memory-viewer-time-zones.ts';
import {
  InMemoryObjectiveOverlays,
  InMemoryObjectiveRecords,
} from '#src/objectives/__tests__/support/in-memory-objectives.ts';
import {
  adaId,
  fixedNow,
  ObjectivesFixtures,
  otherWorkspaceId,
  ownedId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { ObjectiveNotFoundError } from '#src/objectives/errors.ts';
import { StoredObjectiveAttention } from '#src/objectives/services/objective-attention/objective-attention.ts';
import { TrackerRecords } from '#src/objectives/services/tracker-records/tracker-records.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** Launch's epics E1 and E3, stored in the founding workspace with the tickets a test names. */
class StoredAttention {
  static ticket(
    externalId: string,
    epicId: string,
    overrides: Partial<Ticket> = {},
  ): Ticket {
    return ObjectivesFixtures.ticket({
      externalId,
      epicId,
      position: 0,
      dueDate: '2026-11-01',
      ...overrides,
    });
  }

  static async of(
    tickets: Ticket[],
    truncated = false,
    timeZones = new InMemoryViewerTimeZones(),
  ) {
    const records = new InMemoryObjectiveRecords().add(
      ObjectivesFixtures.target(),
    );
    await records.replace({
      connectionId: ownedId,
      records: TrackerRecords.from({
        ...ObjectivesFixtures.snapshot(),
        tickets,
      }),
      truncated,
      droppedKeys: [],
      syncedAt: fixedNow,
    });
    const attention = new StoredObjectiveAttention({
      reader: records,
      overlayRepository: new InMemoryObjectiveOverlays(),
      dependencies: records,
      timeZones,
    });
    return (id: string, workspaceId = foundingWorkspaceId) =>
      attention.read({ userId: adaId, workspaceId, id, now: fixedNow });
  }
}

const tickets = [
  StoredAttention.ticket('T1', 'E1', { blockedByIds: ['T3'] }),
  StoredAttention.ticket('T3', 'E3'),
];

describe('StoredObjectiveAttention', () => {
  it('lists an initiative’s tickets in the order its page lists the epics', async () => {
    const read = await StoredAttention.of([
      StoredAttention.ticket('T1', 'E1'),
      StoredAttention.ticket('T3', 'E3'),
    ]);

    const { items, incomplete } = await read('PVT_launch');

    expect(items.map(({ ticket }) => ticket.epicId)).toEqual(['E3', 'E1']);
    expect(incomplete).toEqual([]);
  });

  it('lists only an epic’s own tickets, with blockers from another epic', async () => {
    const read = await StoredAttention.of(tickets);

    const { items } = await read('E1');

    expect(items.map(({ ticket }) => ticket.id)).toEqual(['T1']);
    expect(items[0]?.reasons[0]).toMatchObject({
      kind: 'blocked',
      by: [{ id: 'T3' }],
    });
  });

  it('says every epic may be short when the last read was truncated', async () => {
    const read = await StoredAttention.of(tickets, true);

    expect((await read('PVT_launch')).incomplete).toEqual([
      { epicId: 'E2', epicTitle: 'Epic E2', read: 0, total: null },
      { epicId: 'E3', epicTitle: 'Epic E3', read: 1, total: null },
      { epicId: 'E1', epicTitle: 'Epic E1', read: 1, total: null },
    ]);
    expect((await read('E1')).incomplete).toEqual([
      { epicId: 'E1', epicTitle: 'Epic E1', read: 1, total: null },
    ]);
  });

  it('judges a due date by the day where the reading person is', async () => {
    const dueToday = [
      StoredAttention.ticket('T1', 'E1', { dueDate: '2026-11-26' }),
    ];
    const zones = new InMemoryViewerTimeZones();
    zones.zones.set(adaId, 'Pacific/Kiritimati');
    const unplaced = await StoredAttention.of(dueToday);
    const ahead = await StoredAttention.of(dueToday, false, zones);

    expect((await unplaced('E1')).items).toEqual([]);
    expect((await ahead('E1')).items.map(({ reasons }) => reasons)).toEqual([
      [{ kind: 'overdue', dueDate: '2026-11-26', days: 1 }],
    ]);
  });

  it('refuses an objective the workspace hasn’t got', async () => {
    const read = await StoredAttention.of(tickets);

    await expect(read('E1', otherWorkspaceId)).rejects.toBeInstanceOf(
      ObjectiveNotFoundError,
    );
    await expect(read('T1')).rejects.toBeInstanceOf(ObjectiveNotFoundError);
  });
});
