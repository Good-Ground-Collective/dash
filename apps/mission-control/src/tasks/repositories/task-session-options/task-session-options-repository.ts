import { eq } from 'drizzle-orm';
import { z } from 'zod';

import type { Database } from '#src/platform/services/database/database.ts';
import {
  type ChatSessionOptionsView,
  chatSessionOptionsViewSchema,
} from '#src/tasks/contracts/task-chat-routes.ts';
import type { SessionOptions } from '#src/tasks/contracts/session-options/session-options.ts';
import { taskSessionOptionsTable } from '#src/tasks/repositories/task-session-options/task-session-options-table.ts';

const drizzleTaskSessionOptionsRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export interface TaskSessionOptionsRepository {
  /** Stores what the chat's session reported at `now`, replacing the report before. `workspaceId` is the task's. */
  store(props: {
    workspaceId: string;
    taskId: string;
    options: SessionOptions;
    now: Date;
  }): Promise<void>;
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
    options: SessionOptions;
    now: Date;
  }): Promise<void> {
    const report = { ...props.options, reportedAt: props.now };

    await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .insert(taskSessionOptionsTable)
        .values({
          taskId: props.taskId,
          workspaceId: props.workspaceId,
          ...report,
        })
        .onConflictDoUpdate({
          target: taskSessionOptionsTable.taskId,
          set: report,
        }),
    );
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
      : chatSessionOptionsViewSchema.parse({
          ...row,
          reportedAt: row.reportedAt.toISOString(),
        });
  }
}
