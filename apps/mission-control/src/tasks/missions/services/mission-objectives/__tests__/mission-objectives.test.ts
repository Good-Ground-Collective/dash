import { describe, expect, it } from 'vitest';

import {
  ownedId,
  personalId,
  otherWorkspaceId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { ObjectiveNotFoundError } from '#src/objectives/errors.ts';
import { StoredObjectiveDependencyCycles } from '#src/objectives/services/objective-dependency-cycles/objective-dependency-cycles.ts';
import { StoredTickets } from '#src/tasks/missions/__tests__/support/stored-tickets.ts';
import { StoredMissionObjectives } from '#src/tasks/missions/services/mission-objectives/mission-objectives.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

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
    const found = await (
      await objectives()
    ).find({ workspaceId: foundingWorkspaceId, id: 'E1' });

    expect(found.level).toBe('epic');
    expect(ids(found.tickets)).toEqual(['1']);
    expect(ids(found.connectionTickets)).toEqual(['1', '2', '3']);
  });

  it('gives an initiative the tickets of its epics', async () => {
    const found = await (
      await objectives()
    ).find({ workspaceId: foundingWorkspaceId, id: 'PVT_launch' });

    expect(found.level).toBe('initiative');
    expect(ids(found.tickets)).toEqual(['1', '2', '3']);
  });

  it('gives an initiative with no epics no tickets', async () => {
    const found = await (
      await objectives()
    ).find({ workspaceId: foundingWorkspaceId, id: 'PVT_billing' });

    expect(found.tickets).toEqual([]);
    expect(ids(found.connectionTickets)).toEqual(['1', '2', '3']);
  });

  it('refuses an objective the workspace hasn’t got', async () => {
    await expect(
      (await objectives()).find({ workspaceId: otherWorkspaceId, id: 'E1' }),
    ).rejects.toBeInstanceOf(ObjectiveNotFoundError);
  });
});

describe('StoredMissionObjectives over several connections', () => {
  it('takes the objective and its cycles from the first connection that holds it', async () => {
    const records = await StoredTickets.holding([
      { externalId: '1', epicId: 'E1', blockedByIds: ['2'] },
      { externalId: '2', epicId: 'E1', blockedByIds: ['1'] },
    ]);
    await StoredTickets.add({
      records,
      connectionId: personalId,
      tickets: [{ externalId: '9', epicId: 'E1', blockedByIds: ['9'] }],
    });
    const cycles = new StoredObjectiveDependencyCycles({
      reader: records,
      dependencies: records,
    });

    const found = await new StoredMissionObjectives({ reader: records }).find({
      workspaceId: foundingWorkspaceId,
      id: 'E1',
    });

    expect(found.connectionId).toBe(ownedId);
    await expect(
      cycles.findIn({ workspaceId: foundingWorkspaceId, objective: found }),
    ).resolves.toEqual([['1', '2']]);
    await expect(
      cycles.find({ workspaceId: foundingWorkspaceId, id: 'E1' }),
    ).resolves.toEqual([['1', '2']]);
  });
});
