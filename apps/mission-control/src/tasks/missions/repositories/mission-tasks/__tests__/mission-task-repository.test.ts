import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, inject, it } from 'vitest';
import { describe } from 'vitest';

import { claudeTokenTable } from '#src/agent-profiles/repositories/claude-tokens/claude-tokens-table.ts';
import {
  taskIds,
  TaskFixtures,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TasksDatabase } from '#src/tasks/__tests__/support/tasks-database.ts';
import { MissionFixtures } from '#src/tasks/__tests__/support/missions/mission-fixtures.ts';
import { TaskOwnershipError } from '#src/tasks/errors.ts';
import { DrizzleMissionTaskRepository } from '#src/tasks/missions/repositories/mission-tasks/mission-task-repository.ts';

const databaseUrl = inject('databaseUrl');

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
    await expect(store.threads.list(taskIds.ada)).resolves.toHaveLength(1);
    expect(won?.task.mission).toEqual(MissionFixtures.ASKED);
  });

  it('starts again once the earlier mission has ended', async () => {
    const first = await missions.start(MissionFixtures.newMission());
    if (first.kind !== 'started') {
      throw new TypeError(`The start came to ${first.kind}, wanted started`);
    }
    await store.tasks.cancelQueued({
      ownerUserId: taskIds.ada,
      taskId: first.task.id,
      now: TaskFixtures.after(1),
    });

    await expect(
      missions.start(MissionFixtures.newMission()),
    ).resolves.toMatchObject({
      kind: 'started',
    });
  });

  it('stores nothing for another person’s bench', async () => {
    await expect(
      missions.start(
        MissionFixtures.newMission({ benchId: taskIds.graceBench }),
      ),
    ).rejects.toBeInstanceOf(TaskOwnershipError);
    await expect(store.threads.list(taskIds.ada)).resolves.toHaveLength(0);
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

  it('keeps mission threads out of the objective’s research', async () => {
    await missions.start(MissionFixtures.newMission());
    const research = await store.threads.insert({
      thread: TaskFixtures.thread({ scopeKind: 'epic', scopeId: 'I_epic' }),
      now: TaskFixtures.after(1),
    });

    const listed = await store.threads.listForObjective(taskIds.ada, 'I_epic');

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

    await store.database.orm
      .delete(claudeTokenTable)
      .where(eq(claudeTokenTable.id, tokenId));

    await expect(
      store.tasks.find(taskIds.ada, started.task.id),
    ).resolves.toMatchObject({ claudeTokenPinId: null });
  });
});
