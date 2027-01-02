import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';

import type { Database } from '#src/platform/services/database/database.ts';
import type {
  ChatSessionOptionsView,
  SessionOptions,
} from '#src/tasks/contracts/session-options/session-options.ts';
import { heldTaskStates } from '#src/tasks/definitions/task-states/task-states.ts';
import { taskSessionOptionsTable } from '#src/tasks/repositories/task-session-options/task-session-options-table.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';

const drizzleTaskSessionOptionsRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export interface TaskSessionOptionsRepository {
  /**
   * Stores what the chat's session reported at `now`, replacing the report before, and answers
   * `true`. Answers `false` and changes nothing unless the task is held under `claimId`.
   * `workspaceId` is the task's.
   */
  store(props: {
    workspaceId: string;
    taskId: string;
    claimId: string;
    options: SessionOptions;
    now: Date;
  }): Promise<boolean>;
  /** The chat's latest report, or `null` when it has none in the workspace. */
  find(props: {
    workspaceId: string;
    taskId: string;
  }): Promise<ChatSessionOptionsView | null>;
}

export class DrizzleTaskSessionOptionsRepository implements TaskSessionOptionsRepository {
  private readonly database: Database;

  constructor(
    props: z.input<typeof drizzleTaskSessionOptionsRepositoryPropsSchema>,
  ) {
    this.database =
      drizzleTaskSessionOptionsRepositoryPropsSchema.parse(props).database;
  }

  async store(props: {
    workspaceId: string;
    taskId: string;
    claimId: string;
    options: SessionOptions;
    now: Date;
  }): Promise<boolean> {
    const report = { ...props.options, reportedAt: props.now };

    return this.database.inWorkspace(props.workspaceId, async (transaction) => {
      const [held] = await transaction
        .select({ id: taskTable.id })
        .from(taskTable)
        .where(
          and(
            eq(taskTable.id, props.taskId),
            eq(taskTable.claimId, props.claimId),
            inArray(taskTable.state, heldTaskStates),
          ),
        )
        .for('update');
      if (held === undefined) {
        return false;
      }

      await transaction
        .insert(taskSessionOptionsTable)
        .values({
          taskId: props.taskId,
          workspaceId: props.workspaceId,
          ...report,
        })
        .onConflictDoUpdate({
          target: taskSessionOptionsTable.taskId,
          set: report,
        });
      return true;
    });
  }

  async find(props: {
    workspaceId: string;
    taskId: string;
  }): Promise<ChatSessionOptionsView | null> {
    const [row] = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select()
        .from(taskSessionOptionsTable)
        .where(eq(taskSessionOptionsTable.taskId, props.taskId)),
    );
    return row === undefined
      ? null
      : {
          models: row.models,
          commands: row.commands,
          currentModel: row.currentModel,
          reportedAt: row.reportedAt.toISOString(),
        };
  }
}
