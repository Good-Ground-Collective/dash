import { eq } from 'drizzle-orm';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { claudeTokenTable } from '#src/agent-profiles/repositories/claude-tokens/claude-tokens-table.ts';
import {
  taskIds,
  TaskFixtures,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TasksDatabase } from '#src/tasks/__tests__/support/tasks-database.ts';
import { MissionFixtures } from '#src/tasks/__tests__/support/missions/mission-fixtures.ts';
import { TaskOwnershipError } from '#src/tasks/errors.ts';
import { DrizzleMissionTaskRepository } from '#src/tasks/missions/repositories/mission-tasks/mission-task-repository.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
const founding = { workspaceId: foundingWorkspaceId };

describe.skipIf(databaseUrl === null)('DrizzleMissionTaskRepository', () => {
  let store: TasksDatabase;
  let missions: DrizzleMissionTaskRepository;
  beforeAll(async () => {
    store = await TasksDatabase.open({
      serverUrl: databaseUrl ?? '',
      name: 'dash_test_mission_tasks',
    });
    missions = new DrizzleMissionTaskRepository({ database: store.database });
  });
  beforeEach(async () => {
    await store.reset();
  });
  afterAll(async () => {
    await store.close();
  });

  it('lets one of two concurrent starts win and leaves no orphan thread', async () => {
    const results = await Promise.all([
      missions.start(MissionFixtures.newMission()),
      missions.start(MissionFixtures.newMission()),
    ]);

    const [won] = results.filter((result) => result.kind === 'started');
    const [lost] = results.filter(
      (result) => result.kind === 'already_running',
    );
    expect(lost).toEqual({
      kind: 'already_running',
      threadId: won?.thread.id,
      taskId: won?.task.id,
    });
    await expect(store.threads.list(founding)).resolves.toHaveLength(1);
    expect(won?.task.mission).toEqual(MissionFixtures.ASKED);
  });

  const graces = { ownerUserId: taskIds.grace, benchId: taskIds.graceBench };

  it('lets one of two members’ concurrent starts win', async () => {
    const results = await Promise.all([
      missions.start(MissionFixtures.newMission()),
      missions.start(MissionFixtures.newMission(graces)),
    ]);

    expect(results.map(({ kind }) => kind).toSorted()).toEqual([
      'already_running',
      'started',
    ]);
    await expect(store.threads.list(founding)).resolves.toHaveLength(1);
  });

  it('answers a colleague’s start with the open mission', async () => {
    const open = await LatestMissions.start(missions);

    await expect(
      missions.start(MissionFixtures.newMission(graces)),
    ).resolves.toMatchObject({ kind: 'already_running', taskId: open });
  });
});

describe.skipIf(databaseUrl === null)('One open mission per workspace', () => {
  let store: TasksDatabase;
  let missions: DrizzleMissionTaskRepository;
  beforeAll(async () => {
    store = await TasksDatabase.open({
      serverUrl: databaseUrl ?? '',
      name: 'dash_test_mission_workspace_tasks',
    });
    missions = new DrizzleMissionTaskRepository({ database: store.database });
  });
  beforeEach(async () => {
    await store.reset();
  });
  afterAll(async () => {
    await store.close();
  });

  it('keeps one open mission on the objective in each workspace', async () => {
    const elsewhere = MissionFixtures.newMission({
      workspaceId: taskIds.otherWorkspace,
      benchId: null,
    });
    const here = await LatestMissions.start(missions);

    const started = await missions.start(elsewhere);
    const again = await missions.start(elsewhere);

    expect(started.kind).toBe('started');
    expect(again).toMatchObject({ kind: 'already_running' });
    expect(again).not.toMatchObject({ taskId: here });
    await expect(
      missions.start(MissionFixtures.newMission()),
    ).resolves.toMatchObject({ kind: 'already_running', taskId: here });
  });

  it('starts again once the earlier mission has ended', async () => {
    const first = await LatestMissions.start(missions);
    await LatestMissions.end(store, first, 1);

    await expect(LatestMissions.start(missions)).resolves.not.toBe(first);
  });
});

describe.skipIf(databaseUrl === null)('A stored mission', () => {
  let store: TasksDatabase;
  let missions: DrizzleMissionTaskRepository;
  beforeAll(async () => {
    store = await TasksDatabase.open({
      serverUrl: databaseUrl ?? '',
      name: 'dash_test_stored_missions',
    });
    missions = new DrizzleMissionTaskRepository({ database: store.database });
  });
  beforeEach(async () => {
    await store.reset();
  });
  afterAll(async () => {
    await store.close();
  });

  it('stores nothing for another workspace’s bench', async () => {
    await store.moveBench({
      benchId: taskIds.graceBench,
      workspaceId: taskIds.otherWorkspace,
    });

    await expect(
      missions.start(
        MissionFixtures.newMission({ benchId: taskIds.graceBench }),
      ),
    ).rejects.toBeInstanceOf(TaskOwnershipError);
    await expect(store.threads.list(founding)).resolves.toHaveLength(0);
  });

  it('keeps mission threads out of the objective’s research', async () => {
    await missions.start(MissionFixtures.newMission());
    const research = await store.threads.insert({
      thread: TaskFixtures.thread({ scopeKind: 'epic', scopeId: 'I_epic' }),
      now: TaskFixtures.after(1),
    });

    const listed = await store.threads.listForObjective({
      workspaceId: foundingWorkspaceId,
      scopeId: 'I_epic',
    });

    expect(listed.map((thread) => thread.id)).toEqual([research.id]);
  });

  it('unpins a token that is deleted', async () => {
    const agentId = await store.claudeTokens.addAgent();
    const tokenId = await store.claudeTokens.lend({ agentId });
    const started = await missions.start(
      MissionFixtures.newMission({ agentId, claudeTokenPinId: tokenId }),
    );
    if (started.kind !== 'started') {
      throw new TypeError(`The start came to ${started.kind}, wanted started`);
    }

    await store.database.system
      .delete(claudeTokenTable)
      .where(eq(claudeTokenTable.id, tokenId));

    await expect(
      store.tasks.find({
        workspaceId: foundingWorkspaceId,
        taskId: started.task.id,
      }),
    ).resolves.toMatchObject({ claudeTokenPinId: null });
  });
});

/** Missions started and ended through the repository under test. */
class LatestMissions {
  static async start(missions: DrizzleMissionTaskRepository): Promise<string> {
    const started = await missions.start(MissionFixtures.newMission());
    if (started.kind !== 'started') {
      throw new TypeError(`The start came to ${started.kind}, wanted started`);
    }
    return started.task.id;
  }

  static async end(
    store: TasksDatabase,
    taskId: string,
    seconds: number,
  ): Promise<void> {
    await store.tasks.cancelQueued({
      workspaceId: foundingWorkspaceId,
      taskId,
      now: TaskFixtures.after(seconds),
    });
  }
}

describe.skipIf(databaseUrl === null)('The latest mission', () => {
  let store: TasksDatabase;
  let missions: DrizzleMissionTaskRepository;
  beforeAll(async () => {
    store = await TasksDatabase.open({
      serverUrl: databaseUrl ?? '',
      name: 'dash_test_latest_missions',
    });
    missions = new DrizzleMissionTaskRepository({ database: store.database });
  });
  beforeEach(async () => {
    await store.reset();
  });
  afterAll(async () => {
    await store.close();
  });

  const asked = {
    workspaceId: foundingWorkspaceId,
    objectiveId: MissionFixtures.ASKED.objectiveId,
  };

  it('is the one that ended last, until another is open', async () => {
    const endedLast = await LatestMissions.start(missions);
    await LatestMissions.end(store, endedLast, 9);
    const endedFirst = await LatestMissions.start(missions);
    await LatestMissions.end(store, endedFirst, 2);

    await expect(missions.latestForObjective(asked)).resolves.toMatchObject({
      id: endedLast,
    });

    const open = await LatestMissions.start(missions);

    await expect(missions.latestForObjective(asked)).resolves.toMatchObject({
      id: open,
    });
  });

  it('is never another workspace’s or objective’s', async () => {
    await LatestMissions.start(missions);

    await expect(
      missions.latestForObjective({
        ...asked,
        workspaceId: taskIds.otherWorkspace,
      }),
    ).resolves.toBeNull();
    await expect(
      missions.latestForObjective({ ...asked, objectiveId: 'I_other' }),
    ).resolves.toBeNull();
  });
});
