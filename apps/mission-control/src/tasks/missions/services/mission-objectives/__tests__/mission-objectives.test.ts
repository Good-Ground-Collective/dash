import { describe, expect, it } from 'vitest';

import {
  adaId,
  graceId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { ObjectiveNotFoundError } from '#src/objectives/errors.ts';
import { StoredTickets } from '#src/tasks/missions/__tests__/support/stored-tickets.ts';
import { StoredMissionObjectives } from '#src/tasks/missions/services/mission-objectives/mission-objectives.ts';

describe('StoredMissionObjectives', () => {
  const objectives = async () =>
    new StoredMissionObjectives({
      reader: await StoredTickets.holding([
        { externalId: '1', epicId: 'E1' },
        { externalId: '2', epicId: 'E3' },
        { externalId: '3', epicId: 'E2' },
      ]),
    });

  const ids = (tickets: readonly { nodeId: string }[]) =>
    tickets.map(({ nodeId }) => nodeId).toSorted();

  it('gives an epic its own tickets and its connection’s', async () => {
    const found = await (await objectives()).find({ userId: adaId, id: 'E1' });

    expect(found.level).toBe('epic');
    expect(ids(found.tickets)).toEqual(['1']);
    expect(ids(found.connectionTickets)).toEqual(['1', '2', '3']);
  });

  it('gives an initiative the tickets of its epics', async () => {
    const found = await (
      await objectives()
    ).find({ userId: adaId, id: 'PVT_launch' });

    expect(found.level).toBe('initiative');
    expect(ids(found.tickets)).toEqual(['1', '2', '3']);
  });

  it('gives an initiative with no epics no tickets', async () => {
    const found = await (
      await objectives()
    ).find({ userId: adaId, id: 'PVT_billing' });

    expect(found.tickets).toEqual([]);
    expect(ids(found.connectionTickets)).toEqual(['1', '2', '3']);
  });

  it('refuses an objective the person can’t read', async () => {
    await expect(
      (await objectives()).find({ userId: graceId, id: 'E1' }),
    ).rejects.toBeInstanceOf(ObjectiveNotFoundError);
  });
});
