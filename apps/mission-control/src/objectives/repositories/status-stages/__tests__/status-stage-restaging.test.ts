import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { ownedId } from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { StoredStatusStages } from '#src/objectives/repositories/status-stages/__tests__/support/stored-status-stages.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
const stored = new StoredStatusStages();

const north = {
  connectionId: ownedId,
  scopeNodeId: 'PVT_north',
  statusName: 'Ready for Refinement',
};

beforeAll(async () => {
  await stored.open({
    serverUrl: databaseUrl,
    name: 'dash_test_status_stage_restaging',
  });
});

beforeEach(async () => {
  await stored.reset();
});

afterAll(async () => {
  await stored.close();
});

describe.skipIf(databaseUrl === null)('an epic in several Projects', () => {
  const south = { ...north, scopeNodeId: 'PVT_south' };
  const read = {
    connectionId: ownedId,
    provider: 'github',
    records: StoredStatusStages.sharedEpic(),
  };

  it('lists its status under the first Project only', async () => {
    await stored.read(read);

    const lists = await stored
      .repository()
      .listFor({ workspaceId: foundingWorkspaceId });

    expect(lists.map(({ scopeNodeId }) => scopeNodeId)).toEqual(['PVT_north']);
  });

  it('moves the epic and its ticket for a choice on the first Project, and keeps them there through a read', async () => {
    await stored.read(read);

    await stored.repository().setOverride({
      ...north,
      workspaceId: foundingWorkspaceId,
      stage: 'review',
    });
    const moved = await stored.stages();
    await stored.read(read);

    expect(moved).toEqual([
      ['E_shared', 'review'],
      ['T_shared', 'review'],
    ]);
    expect(await stored.stages()).toEqual(moved);
  });

  it('refuses a choice on the other Project and changes nothing now or after a read', async () => {
    await stored.read(read);

    const changed = await stored.repository().setOverride({
      ...south,
      workspaceId: foundingWorkspaceId,
      stage: 'review',
    });
    const before = await stored.stages();
    await stored.read(read);

    expect(changed).toBe(false);
    expect(before).toEqual([
      ['E_shared', 'todo'],
      ['T_shared', 'todo'],
    ]);
    expect(await stored.stages()).toEqual(before);
  });
});

describe.skipIf(databaseUrl === null)('choosing a stage during a read', () => {
  it('keeps a choice committed before the read finishes storing', async () => {
    const repository = stored.repository();
    const connection = { connectionId: ownedId, provider: 'github' };
    await stored.read({
      ...connection,
      records: StoredStatusStages.twoProjects(),
    });
    const beforeChoice = await stored.restaging(connection)({
      records: StoredStatusStages.twoProjects(),
    });
    let insideStore = () => {};
    const reachedStore = new Promise<void>((resolve) => {
      insideStore = resolve;
    });
    let finishStore = () => {};
    const mayFinish = new Promise<void>((resolve) => {
      finishStore = resolve;
    });

    const replaced = stored.read({
      ...connection,
      records: StoredStatusStages.twoProjects(),
      restage: async () => {
        insideStore();
        await mayFinish;
        return beforeChoice;
      },
    });
    await reachedStore;
    const chosen = repository.setOverride({
      ...north,
      workspaceId: foundingWorkspaceId,
      stage: 'review',
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    finishStore();

    await Promise.all([replaced, chosen]);

    expect(await chosen).toBe(true);
    expect(await stored.stages()).toEqual([
      ['E_north', 'review'],
      ['E_south', 'todo'],
      ['T_north', 'review'],
      ['T_north_closed', 'todo'],
      ['T_south', 'todo'],
      ['T_south_closed', 'todo'],
    ]);
  });
});
