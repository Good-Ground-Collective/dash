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

const otherWorkspaceId = '00000000-0000-4000-8000-0000000000b0';
const gracesId = '10000000-0000-4000-8000-000000000003';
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
    name: 'dash_test_status_stage_workspaces',
  });
});

beforeEach(async () => {
  await stored.reset();
});

afterAll(async () => {
  await stored.close();
});

describe.skipIf(databaseUrl === null)('two workspaces', () => {
  const read = {
    provider: 'github',
    records: StoredStatusStages.twoProjects(),
  };

  it('lists and changes only the workspace’s statuses, whoever added the connection', async () => {
    await stored.database.addGracesConnection({
      id: gracesId,
      workspaceId: otherWorkspaceId,
    });
    await stored.read({ ...read, connectionId: ownedId });
    await stored.read({ ...read, connectionId: gracesId });
    const repository = stored.repository();

    const theirs = await repository.listFor({ workspaceId: otherWorkspaceId });
    const refused = await repository.setOverride({
      ...north,
      workspaceId: otherWorkspaceId,
      stage: 'done',
    });
    const chosen = await repository.setOverride({
      ...north,
      connectionId: gracesId,
      workspaceId: otherWorkspaceId,
      stage: 'done',
    });

    expect(theirs.map(({ account }) => account)).toEqual(['beta', 'beta']);
    expect([refused, chosen]).toEqual([false, true]);
    expect(await repository.overridesOf({ connectionId: ownedId })).toEqual([]);
  });

  it('lists a connection another member added', async () => {
    await stored.database.addGracesConnection({
      id: gracesId,
      workspaceId: foundingWorkspaceId,
    });
    await stored.read({ ...read, connectionId: gracesId });

    const lists = await stored
      .repository()
      .listFor({ workspaceId: foundingWorkspaceId });

    expect(lists.map(({ account }) => account)).toEqual(['beta', 'beta']);
  });
});
