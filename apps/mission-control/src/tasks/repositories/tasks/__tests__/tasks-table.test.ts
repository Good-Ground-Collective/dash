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

import { TaskFixtures } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TasksDatabase } from '#src/tasks/__tests__/support/tasks-database.ts';
import { MissionFixtures } from '#src/tasks/__tests__/support/missions/mission-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import { TaskRows } from '#src/tasks/repositories/tasks/task-rows.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');

const { objectiveId, scopeKind, scopeId, settings } = MissionFixtures.ASKED;

describe.skipIf(databaseUrl === null)(
  'The task table’s mission columns',
  () => {
    let store: TasksDatabase;
    beforeAll(async () => {
      store = await TasksDatabase.open({
        serverUrl: databaseUrl ?? '',
        name: 'dash_test_mission_columns',
      });
    });
    beforeEach(async () => {
      await store.reset();
    });
    afterAll(async () => {
      await store.close();
    });

    it.each([
      { missionObjectiveId: objectiveId },
      { missionScopeKind: scopeKind },
      { missionScopeId: scopeId },
      { missionSettings: settings },
      {
        missionObjectiveId: objectiveId,
        missionScopeKind: scopeKind,
        missionScopeId: scopeId,
      },
    ])('refuses a partly set mission: %o', async (columns) => {
      const thread = await store.threads.insert({
        thread: TaskFixtures.thread(),
        now: TaskFixtures.after(0),
      });
      const values = TaskRows.values(TaskFixtures.task(thread.id));

      const { system } = store.database;

      await expect(
        system.insert(taskTable).values({ ...values, ...columns }),
      ).rejects.toMatchObject({
        cause: { code: '23514', constraint: 'task_mission_columns_check' },
      });
    });

    it('takes a whole mission and a task that is none', async () => {
      const mission = await TaskQueueing.queue(store, {
        kind: 'chat',
        mission: MissionFixtures.ASKED,
      });
      const plain = await TaskQueueing.queue(store);

      expect(mission.mission).toEqual(MissionFixtures.ASKED);
      expect(plain.mission).toBeNull();
    });

    it('refuses to read settings of another shape', async () => {
      const task = await TaskQueueing.queue(store, {
        kind: 'chat',
        mission: MissionFixtures.ASKED,
      });
      await store.database.system
        .update(taskTable)
        .set({ missionSettings: { ...settings, ticketsInFlight: 0 } })
        .where(eq(taskTable.id, task.id));

      await expect(
        store.tasks.find({ workspaceId: foundingWorkspaceId, taskId: task.id }),
      ).rejects.toThrow('ticketsInFlight');
    });
  },
);
