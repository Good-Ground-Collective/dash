import { eq } from 'drizzle-orm';
import { expect, it } from 'vitest';

import { MissionFixtures } from '#src/tasks/__tests__/support/missions/mission-fixtures.ts';
import { TaskFixtures } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { TasksDatabase } from '#src/tasks/__tests__/support/tasks-database.ts';
import { openTaskStates } from '#src/tasks/definitions/task-states/task-states.ts';
import { PreparationChatAlreadyOpenError } from '#src/tasks/errors.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';

const preparation = {
  kind: 'chat',
  preparationObjectiveId: MissionFixtures.ASKED.objectiveId,
} as const;

/** What the database itself holds a preparation chat to. */
export class PreparationColumnCases {
  static define(database: () => TasksDatabase): void {
    PreparationColumnCases.refusesOtherTasks(database);
    PreparationColumnCases.holdsWhileOpen(database);
    PreparationColumnCases.storesOneOfSeveral(database);
  }

  private static refusesOtherTasks(database: () => TasksDatabase): void {
    it.each([
      { task: 'research task', changes: { kind: 'research' } },
      {
        task: 'mission',
        changes: { kind: 'chat', mission: MissionFixtures.ASKED },
      },
    ])('refuses a $task that prepares an objective', async ({ changes }) => {
      await expect(
        TaskQueueing.queue(database(), {
          ...changes,
          preparationObjectiveId: preparation.preparationObjectiveId,
        }),
      ).rejects.toMatchObject({
        cause: { code: '23514', constraint: 'task_preparation_check' },
      });
    });
  }

  private static holdsWhileOpen(database: () => TasksDatabase): void {
    it.each(openTaskStates)(
      'holds the objective while its preparation chat is %s',
      async (state) => {
        const first = await TaskQueueing.queue(database(), preparation);
        await database()
          .database.system.update(taskTable)
          .set({ state })
          .where(eq(taskTable.id, first.id));

        await expect(
          TaskQueueing.queue(database(), preparation),
        ).rejects.toMatchObject({ taskId: first.id });
      },
    );
  }

  private static storesOneOfSeveral(database: () => TasksDatabase): void {
    it('stores one of several preparation chats started at once', async () => {
      const { threadId: _, ...task } = TaskFixtures.task('', preparation);

      const results = await Promise.allSettled(
        Array.from({ length: 4 }, () =>
          database().tasks.insertInNewThread({
            thread: TaskFixtures.thread(),
            task,
          }),
        ),
      );

      const refused = results.filter((result) => result.status === 'rejected');
      expect(refused).toHaveLength(3);
      expect(refused.map((result) => result.reason)).toEqual(
        refused.map(() => expect.any(PreparationChatAlreadyOpenError)),
      );
    });
  }
}
