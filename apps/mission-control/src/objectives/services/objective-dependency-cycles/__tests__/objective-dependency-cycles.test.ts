import type { Ticket } from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import { InMemoryObjectiveRecords } from '#src/objectives/__tests__/support/in-memory-objectives.ts';
import {
  fixedNow,
  ObjectivesFixtures,
  ownedId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { ObjectiveNotFoundError } from '#src/objectives/errors.ts';
import { StoredObjectiveDependencyCycles } from '#src/objectives/services/objective-dependency-cycles/objective-dependency-cycles.ts';
import { TrackerRecords } from '#src/objectives/services/tracker-records/tracker-records.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const graceWorkspaceId = '00000000-0000-4000-8000-0000000000b0';

/** An initiative whose epics E1 and E3 hold the tickets a test names, stored in the founding workspace. */
class StoredObjective {
  static ticket(
    externalId: string,
    epicId: string,
    blockedByIds: string[],
    state: Ticket['state'] = 'open',
  ): Ticket {
    return ObjectivesFixtures.ticket({
      externalId,
      epicId,
      position: 0,
      blockedByIds,
      state,
    });
  }

  static async cyclesOf(tickets: Ticket[]) {
    const records = new InMemoryObjectiveRecords().add(
      ObjectivesFixtures.target(),
    );
    await records.replace({
      connectionId: ownedId,
      records: TrackerRecords.from({
        ...ObjectivesFixtures.snapshot(),
        tickets,
      }),
      truncated: false,
      droppedKeys: [],
      syncedAt: fixedNow,
    });
    return new StoredObjectiveDependencyCycles({
      reader: records,
      dependencies: records,
    });
  }
}

describe('StoredObjectiveDependencyCycles', () => {
  it('finds no cycle among tickets that block each other in one direction', async () => {
    const cycles = await StoredObjective.cyclesOf([
      StoredObjective.ticket('T1', 'E1', ['T2']),
      StoredObjective.ticket('T2', 'E1', ['T3']),
      StoredObjective.ticket('T3', 'E1', []),
    ]);

    expect(
      await cycles.find({ workspaceId: foundingWorkspaceId, id: 'E1' }),
    ).toEqual([]);
  });

  it('finds two tickets of an epic that block each other', async () => {
    const cycles = await StoredObjective.cyclesOf([
      StoredObjective.ticket('T1', 'E1', ['T2']),
      StoredObjective.ticket('T2', 'E1', ['T1']),
    ]);

    expect(
      await cycles.find({ workspaceId: foundingWorkspaceId, id: 'E1' }),
    ).toEqual([['T1', 'T2']]);
  });

  it('finds a cycle across two epics for their initiative and for each of the epics', async () => {
    const cycles = await StoredObjective.cyclesOf([
      StoredObjective.ticket('T1', 'E1', ['T4']),
      StoredObjective.ticket('T4', 'E3', ['T1']),
    ]);

    expect(
      await cycles.find({ workspaceId: foundingWorkspaceId, id: 'PVT_launch' }),
    ).toEqual([['T1', 'T4']]);
    expect(
      await cycles.find({ workspaceId: foundingWorkspaceId, id: 'E1' }),
    ).toEqual([['T1', 'T4']]);
    expect(
      await cycles.find({ workspaceId: foundingWorkspaceId, id: 'E3' }),
    ).toEqual([['T1', 'T4']]);
  });
});

describe('StoredObjectiveDependencyCycles leaving cycles out', () => {
  it('leaves out a cycle that holds none of the epic’s tickets', async () => {
    const cycles = await StoredObjective.cyclesOf([
      StoredObjective.ticket('T1', 'E1', ['T4']),
      StoredObjective.ticket('T4', 'E3', ['T5']),
      StoredObjective.ticket('T5', 'E3', ['T4']),
    ]);

    expect(
      await cycles.find({ workspaceId: foundingWorkspaceId, id: 'E1' }),
    ).toEqual([]);
  });

  it('leaves a closed ticket out of cycles', async () => {
    const cycles = await StoredObjective.cyclesOf([
      StoredObjective.ticket('T1', 'E1', ['T2']),
      StoredObjective.ticket('T2', 'E1', ['T1'], 'closed'),
    ]);

    expect(
      await cycles.find({ workspaceId: foundingWorkspaceId, id: 'E1' }),
    ).toEqual([]);
  });

  it('refuses an objective the workspace hasn’t got', async () => {
    const cycles = await StoredObjective.cyclesOf([]);

    await expect(
      cycles.find({ workspaceId: graceWorkspaceId, id: 'E1' }),
    ).rejects.toBeInstanceOf(ObjectiveNotFoundError);
    await expect(
      cycles.find({ workspaceId: foundingWorkspaceId, id: 'E_unknown' }),
    ).rejects.toBeInstanceOf(ObjectiveNotFoundError);
  });
});
