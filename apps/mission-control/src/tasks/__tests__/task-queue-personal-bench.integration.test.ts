import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { InMemoryTaskAgents } from '#src/tasks/__tests__/support/agents/in-memory-task-agents.ts';
import { CapableBenches } from '#src/tasks/__tests__/support/benches/capable-benches.ts';
import { InMemoryObjectiveLinks } from '#src/tasks/__tests__/support/in-memory-objective-links.ts';
import { TaskBenchPrincipals } from '#src/tasks/__tests__/support/services/task-bench-principals.ts';
import {
  taskEpoch,
  TaskFixtures,
  taskIds,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TasksDatabase } from '#src/tasks/__tests__/support/tasks-database.ts';
import type { ResearchThread } from '#src/tasks/contracts/task.ts';
import { StoredObjectiveLinks } from '#src/tasks/services/objective-links/objective-links.ts';
import { PrincipalOwnedTaskBenches } from '#src/tasks/services/owned-task-benches/owned-task-benches.ts';
import { ThreadedTaskAnnouncements } from '#src/tasks/services/task-announcements/task-announcements.ts';
import { ListenedTaskChanges } from '#src/tasks/services/task-changes/task-changes.ts';
import {
  OwnedTaskQueue,
  type TaskQueue,
} from '#src/tasks/services/task-queue/task-queue.ts';
import { DrizzleWorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
const grace = {
  userId: taskIds.grace,
  workspaceId: foundingWorkspaceId,
};

let store: TasksDatabase;

/**
 * A colleague asking for work on the desk bench just after its pairer marked it Personal: routing
 * still reads the bench as Shared, so only the check made while storing can refuse.
 */
class LateColleague {
  static queue(): TaskQueue {
    const { database, threads, tasks, settings } = store;
    return new OwnedTaskQueue({
      benches: new PrincipalOwnedTaskBenches({
        principals: new TaskBenchPrincipals(),
        settings,
      }),
      threads,
      tasks,
      announcements: new ThreadedTaskAnnouncements({
        threads,
        changes: new ListenedTaskChanges(),
      }),
      objectives: new StoredObjectiveLinks({
        objectives: new InMemoryObjectiveLinks({
          visibleTo: () => foundingWorkspaceId,
        }),
      }),
      capabilities: new CapableBenches(),
      agents: new InMemoryTaskAgents(),
      workspaces: new DrizzleWorkspaceRepository({ database }),
    });
  }

  /** The colleague's answered thread, whose one task was cancelled. */
  static async answered(): Promise<{ thread: ResearchThread; taskId: string }> {
    const ownerUserId = taskIds.grace;
    const { id } = await store.threads.insert({
      thread: TaskFixtures.thread({ ownerUserId }),
      now: taskEpoch,
    });
    const task = await store.tasks.insert(
      TaskFixtures.task(id, { ownerUserId }),
    );
    await store.tasks.cancelQueued({
      workspaceId: foundingWorkspaceId,
      taskId: task.id,
      now: TaskFixtures.after(1),
    });
    const thread = await store.threads.setStatus({
      workspaceId: foundingWorkspaceId,
      threadId: id,
      status: 'answered',
      now: TaskFixtures.after(2),
    });
    if (thread === null) {
      throw new TypeError('The thread was not stored');
    }
    return { thread, taskId: task.id };
  }
}

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await TasksDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_personal_bench_queue',
    });
  }
});

beforeEach(async () => {
  if (databaseUrl !== null) {
    await store.reset();
  }
});

afterAll(async () => {
  if (databaseUrl !== null) {
    await store.close();
  }
});

describe.skipIf(databaseUrl === null)(
  'OwnedTaskQueue on a bench that has just turned Personal',
  () => {
    const refusal = { statusCode: 409, code: 'TASK_BENCH_PERSONAL' };

    it('starts no thread for a refused question', async () => {
      await store.markPersonal(taskIds.deskBench);

      await expect(
        LateColleague.queue().create({
          ...grace,
          question: 'Which queue suits a long run?',
          benchId: taskIds.deskBench,
        }),
      ).rejects.toMatchObject(refusal);

      await expect(store.threads.list(grace)).resolves.toEqual([]);
    });

    it.each([
      [
        'follow-up',
        async (asked: { thread: ResearchThread; taskId: string }) =>
          LateColleague.queue().followUp({
            ...grace,
            threadId: asked.thread.id,
            question: 'And a short one?',
            benchId: taskIds.deskBench,
          }),
      ],
      [
        'retry',
        async (asked: { thread: ResearchThread; taskId: string }) =>
          LateColleague.queue().retry({ ...grace, taskId: asked.taskId }),
      ],
    ])(
      'leaves an answered thread as it was for a refused %s',
      async (_, ask) => {
        const asked = await LateColleague.answered();
        await store.markPersonal(taskIds.deskBench);

        await expect(ask(asked)).rejects.toMatchObject(refusal);

        await expect(store.threads.list(grace)).resolves.toEqual([
          asked.thread,
        ]);
        await expect(
          store.tasks.listForThread({
            workspaceId: foundingWorkspaceId,
            threadId: asked.thread.id,
          }),
        ).resolves.toHaveLength(1);
      },
    );
  },
);
