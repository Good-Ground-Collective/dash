import { randomUUID } from 'node:crypto';

import { eq } from 'drizzle-orm';
import { expect, it } from 'vitest';

import {
  TaskFixtures,
  taskIds,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { TasksDatabase } from '#src/tasks/__tests__/support/tasks-database.ts';
import { TranscriptTaskMissingError } from '#src/tasks/errors.ts';
import { taskTranscriptEntryTable } from '#src/tasks/repositories/task-transcript/task-transcript-table.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** The workspace each stored transcript line carries, which only the database holds. */
export class TranscriptWorkspaceCases {
  static defineBenchLines(database: () => TasksDatabase): void {
    it("gives the bench's lines their task's workspace", async () => {
      const chat = await TranscriptWorkspaceCases.chatElsewhere(database());

      await database().transcript.store({
        workspaceId: taskIds.otherWorkspace,
        taskId: chat.id,
        claimId: randomUUID(),
        entries: [{ seq: 1, role: 'agent', text: 'Looking.' }],
        now: TaskFixtures.after(1),
      });

      await expect(
        TranscriptWorkspaceCases.workspacesOf(database(), chat.id),
      ).resolves.toEqual([taskIds.otherWorkspace]);
    });

    it('refuses lines for a task that does not exist', async () => {
      await expect(
        database().transcript.store({
          workspaceId: foundingWorkspaceId,
          taskId: randomUUID(),
          claimId: randomUUID(),
          entries: [{ seq: 1, role: 'agent', text: 'Looking.' }],
          now: TaskFixtures.after(1),
        }),
      ).rejects.toBeInstanceOf(TranscriptTaskMissingError);
    });

    it("refuses a line in another workspace than its task's", async () => {
      const chat = await TranscriptWorkspaceCases.chatElsewhere(database());

      await expect(
        database().database.system.insert(taskTranscriptEntryTable).values({
          workspaceId: foundingWorkspaceId,
          taskId: chat.id,
          seq: 1,
          role: 'agent',
          text: 'Looking.',
        }),
      ).rejects.toMatchObject({
        cause: { constraint: 'task_transcript_entry_task_workspace_fk' },
      });
    });
  }

  static defineOwnerLines(database: () => TasksDatabase): void {
    it("gives the owner's line its task's workspace", async () => {
      const chat = await TranscriptWorkspaceCases.chatElsewhere(database());

      await database().chatMessages.recordMessage({
        workspaceId: taskIds.otherWorkspace,
        authorUserId: taskIds.ada,
        taskId: chat.id,
        text: 'Hello',
        imageIds: [],
        sendNow: false,
        now: TaskFixtures.after(1),
      });

      await expect(
        TranscriptWorkspaceCases.workspacesOf(database(), chat.id),
      ).resolves.toEqual([taskIds.otherWorkspace]);
    });
  }

  /** A chat in the second workspace, on the desk bench moved there. */
  private static async chatElsewhere(database: TasksDatabase) {
    await database.moveBench({
      benchId: taskIds.deskBench,
      workspaceId: taskIds.otherWorkspace,
    });
    return TaskQueueing.queue(database, {
      kind: 'chat',
      workspaceId: taskIds.otherWorkspace,
    });
  }

  private static async workspacesOf(
    database: TasksDatabase,
    taskId: string,
  ): Promise<string[]> {
    const rows = await database.database.system
      .select({ workspaceId: taskTranscriptEntryTable.workspaceId })
      .from(taskTranscriptEntryTable)
      .where(eq(taskTranscriptEntryTable.taskId, taskId));
    return rows.map((row) => row.workspaceId);
  }
}
