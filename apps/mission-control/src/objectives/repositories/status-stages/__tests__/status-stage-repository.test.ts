import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';
import { jiraSiteId } from '#src/objectives/__tests__/support/jira-reconciling.ts';
import {
  ObjectivesFixtures,
  ownedId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import {
  refinement,
  StoredStatusStages,
} from '#src/objectives/repositories/status-stages/__tests__/support/stored-status-stages.ts';
import { objectiveSyncTable } from '#src/objectives/repositories/objective-records/objective-records-table.ts';
import { TrackerRecords } from '#src/objectives/services/tracker-records/tracker-records.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const otherWorkspaceId = '00000000-0000-4000-8000-0000000000b0';

const databaseUrl = inject('databaseUrl');
const stored = new StoredStatusStages();

const north = {
  connectionId: ownedId,
  scopeNodeId: 'PVT_north',
  statusName: 'Ready for Refinement',
};

const todoEverywhere = [
  'E_north',
  'E_south',
  'T_north',
  'T_north_closed',
  'T_south',
  'T_south_closed',
].map((id) => [id, 'todo']);

beforeAll(async () => {
  await stored.open({
    serverUrl: databaseUrl,
    name: 'dash_test_status_stage_repository',
  });
});

beforeEach(async () => {
  await stored.reset();
});

afterAll(async () => {
  await stored.close();
});

describe.skipIf(databaseUrl === null)('listing statuses', () => {
  it('lists the statuses of each Project under the Project’s title, for the connection’s workspace only', async () => {
    await stored.read({
      connectionId: ownedId,
      provider: 'github',
      records: StoredStatusStages.twoProjects(),
    });

    const lists = await stored
      .repository()
      .listFor({ workspaceId: foundingWorkspaceId });

    expect(
      lists.map(({ title, scopeNodeId, account }) => [
        title,
        scopeNodeId,
        account,
      ]),
    ).toEqual([
      ['North', 'PVT_north', 'acme'],
      ['South', 'PVT_south', 'acme'],
    ]);
    expect(lists[0]?.statuses).toEqual([
      {
        statusName: 'Ready for Refinement',
        defaultStage: 'todo',
        overrideStage: null,
      },
    ]);
    expect(
      await stored.repository().listFor({ workspaceId: otherWorkspaceId }),
    ).toEqual([]);
  });
});

describe.skipIf(databaseUrl === null)('listing a Jira site', () => {
  it('lists a Jira site’s statuses once for the site, titled by its address', async () => {
    await stored.database.addJiraSite({ id: jiraSiteId });
    await stored.read({
      connectionId: jiraSiteId,
      provider: 'jira',
      records: StoredStatusStages.twoProjects(),
    });

    const lists = await stored
      .repository()
      .listFor({ workspaceId: foundingWorkspaceId });

    expect(lists).toHaveLength(1);
    expect(lists[0]).toMatchObject({
      provider: 'jira',
      title: 'acme.atlassian.net',
      scopeNodeId: '',
    });
    expect(lists[0]?.statuses.map(({ statusName }) => statusName)).toEqual([
      'Ready for Refinement',
      'To do',
    ]);
  });
});

describe.skipIf(databaseUrl === null)('default stages', () => {
  it('takes the default stage from the newest read, so a cleared choice returns to it', async () => {
    const { initiative, epic } = ObjectivesFixtures;
    await stored.read({
      connectionId: ownedId,
      provider: 'github',
      records: StoredStatusStages.twoProjects(),
    });
    await stored.read({
      connectionId: ownedId,
      provider: 'github',
      records: TrackerRecords.from({
        ...ObjectivesFixtures.snapshot(),
        initiatives: [initiative({ externalId: 'PVT_north', title: 'North' })],
        epics: [
          epic({
            externalId: 'E_north',
            initiativeIds: ['PVT_north'],
            statusName: 'Ready for Refinement',
            stage: 'review',
          }),
        ],
        tickets: [],
        activity: [],
      }),
    });

    const [list] = await stored
      .repository()
      .listFor({ workspaceId: foundingWorkspaceId });

    expect(list?.statuses).toEqual([
      {
        statusName: 'Ready for Refinement',
        defaultStage: 'review',
        overrideStage: null,
      },
    ]);
  });
});

describe.skipIf(databaseUrl === null)('choosing a stage', () => {
  it('re-stages the open epics and tickets of the Project that carry the status, and no other', async () => {
    await stored.read({
      connectionId: ownedId,
      provider: 'github',
      records: StoredStatusStages.twoProjects(),
    });

    const changed = await stored.repository().setOverride({
      ...north,
      workspaceId: foundingWorkspaceId,
      stage: 'review',
    });

    expect(changed).toBe(true);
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

describe.skipIf(databaseUrl === null)('choosing a stage on a Jira site', () => {
  it('re-stages every initiative, epic and ticket of a Jira site that carries the status', async () => {
    await stored.database.addJiraSite({ id: jiraSiteId });
    await stored.read({
      connectionId: jiraSiteId,
      provider: 'jira',
      records: StoredStatusStages.twoProjects(),
    });

    await stored.repository().setOverride({
      connectionId: jiraSiteId,
      scopeNodeId: '',
      statusName: refinement.statusName,
      workspaceId: foundingWorkspaceId,
      stage: 'wont_do',
    });

    expect(await stored.stages()).toEqual(
      todoEverywhere.map(([id]) => [id, 'wont_do']),
    );
  });
});

describe.skipIf(databaseUrl === null)('choosing a stage across reads', () => {
  it('keeps the chosen stage through the next read and reports it as the choice', async () => {
    const repository = stored.repository();
    const read = {
      connectionId: ownedId,
      provider: 'github',
      records: StoredStatusStages.twoProjects(),
    };
    await stored.read(read);
    await repository.setOverride({
      ...north,
      workspaceId: foundingWorkspaceId,
      stage: 'doing',
    });

    await stored.read(read);

    expect((await stored.stages()).map(([, stage]) => stage)).toEqual([
      'doing',
      'todo',
      'doing',
      'todo',
      'todo',
      'todo',
    ]);
    expect(await repository.overridesOf({ connectionId: ownedId })).toEqual([
      {
        scopeNodeId: 'PVT_north',
        statusName: 'Ready for Refinement',
        stage: 'doing',
      },
    ]);
  });
});

describe.skipIf(databaseUrl === null)('clearing and refusing', () => {
  it('returns the rows to the default stage when the choice is cleared', async () => {
    const repository = stored.repository();
    await stored.read({
      connectionId: ownedId,
      provider: 'github',
      records: StoredStatusStages.twoProjects(),
    });
    await repository.setOverride({
      ...north,
      workspaceId: foundingWorkspaceId,
      stage: 'done',
    });

    const cleared = await repository.setOverride({
      ...north,
      workspaceId: foundingWorkspaceId,
      stage: null,
    });

    expect(cleared).toBe(true);
    expect(await stored.stages()).toEqual(todoEverywhere);
    expect(await repository.overridesOf({ connectionId: ownedId })).toEqual([]);
  });

  it('refuses a status that is not the workspace’s or was never seen, and changes nothing', async () => {
    await stored.read({
      connectionId: ownedId,
      provider: 'github',
      records: StoredStatusStages.twoProjects(),
    });
    const repository = stored.repository();

    const others = await repository.setOverride({
      ...north,
      workspaceId: otherWorkspaceId,
      stage: 'done',
    });
    const unseen = await repository.setOverride({
      ...north,
      statusName: 'Never Seen',
      workspaceId: foundingWorkspaceId,
      stage: 'done',
    });

    expect([others, unseen]).toEqual([false, false]);
    expect(await stored.stages()).toEqual(todoEverywhere);
    expect(await repository.overridesOf({ connectionId: ownedId })).toEqual([]);
  });

  it('refuses a change on an owned connection that has no stored read, and stores nothing for it', async () => {
    const repository = stored.repository();

    const refused = await repository.setOverride({
      ...north,
      workspaceId: foundingWorkspaceId,
      stage: 'done',
    });

    expect(refused).toBe(false);
    expect(
      await stored.database.database.orm.select().from(objectiveSyncTable),
    ).toEqual([]);
  });
});
