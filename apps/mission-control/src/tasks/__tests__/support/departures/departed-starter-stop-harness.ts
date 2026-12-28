import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, inject } from 'vitest';

import {
  TaskFixtures,
  taskIds,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TasksDatabase } from '#src/tasks/__tests__/support/tasks-database.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import { StoredMissionRunControls } from '#src/tasks/missions/services/mission-run-controls/mission-run-controls.ts';
import { DrizzleDepartedStarterTaskRepository } from '#src/tasks/repositories/departed-starter-tasks/departed-starter-task-repository.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';
import { StoredDepartedStarterStop } from '#src/tasks/services/departed-starter-stop/departed-starter-stop.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { DrizzleWorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

/** The stop over a database of its own, reset before each case. */
export class DepartedStarterStopHarness {
  /** When the departure is acted on. */
  readonly now = TaskFixtures.after(60);
  /** Ada leaving the founding workspace. */
  readonly departure = {
    workspaceId: foundingWorkspaceId,
    userIds: [taskIds.ada],
  };
  readonly announced: string[] = [];
  private opened: TasksDatabase | undefined;

  get store(): TasksDatabase {
    if (this.opened === undefined) {
      throw new TypeError('Set DASH_TEST_DATABASE_URL to run these tests');
    }
    return this.opened;
  }

  stopping(): StoredDepartedStarterStop {
    const { store } = this;
    const announcements = {
      announce: async ({ task }: { task: Task }) => {
        this.announced.push(task.id);
      },
      announceThread: async () => {},
    };
    return new StoredDepartedStarterStop({
      departed: new DrizzleDepartedStarterTaskRepository({
        database: store.database,
      }),
      tasks: store.tasks,
      missions: new StoredMissionRunControls({
        tasks: store.tasks,
        controls: store.missionRunControls,
        chatTasks: store.chatTasks,
        workspaces: new DrizzleWorkspaceRepository({
          database: store.database,
        }),
        announcements,
      }),
      announcements,
    });
  }

  async stored(task: Task) {
    const [row] = await this.store.database.system
      .select()
      .from(taskTable)
      .where(eq(taskTable.id, task.id));
    return row!;
  }

  /** Puts the task where a chat whose runner exited is. */
  async resumable(task: Task): Promise<Task> {
    await this.store.database.system
      .update(taskTable)
      .set({
        state: 'resumable',
        resumableAt: this.now,
        sessionId: 'session',
      })
      .where(eq(taskTable.id, task.id));
    return task;
  }

  /** Opens `name` for the suite that calls this, and empties it before each case. */
  static use(name: string): DepartedStarterStopHarness {
    const harness = new DepartedStarterStopHarness();
    const serverUrl = inject('databaseUrl');
    beforeAll(async () => {
      if (serverUrl !== null) {
        harness.opened = await TasksDatabase.open({ serverUrl, name });
      }
    });
    afterAll(async () => {
      await harness.opened?.close();
    });
    beforeEach(async () => {
      await harness.opened?.reset();
      await harness.opened?.claudeTokens.holdOwnTokens();
      harness.announced.length = 0;
    });
    return harness;
  }
}
