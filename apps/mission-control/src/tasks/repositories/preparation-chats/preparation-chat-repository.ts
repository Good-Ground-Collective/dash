import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';

import type {
  Database,
  Transaction,
} from '#src/platform/services/database/database.ts';
import { openTaskStates } from '#src/tasks/definitions/task-states/task-states.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';

/** The thread and task of a preparation chat. */
export interface PreparationChat {
  threadId: string;
  taskId: string;
}

export interface PreparationChatRepository {
  /** The workspace's unended preparation chat for the objective, whoever started it, or null when it has none. */
  findOpen(props: {
    workspaceId: string;
    objectiveId: string;
  }): Promise<PreparationChat | null>;
}

const drizzlePreparationChatRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export class DrizzlePreparationChatRepository implements PreparationChatRepository {
  private readonly database: Database;

  constructor(
    props: z.input<typeof drizzlePreparationChatRepositoryPropsSchema>,
  ) {
    this.database =
      drizzlePreparationChatRepositoryPropsSchema.parse(props).database;
  }

  findOpen(props: {
    workspaceId: string;
    objectiveId: string;
  }): Promise<PreparationChat | null> {
    return this.database.inWorkspace(props.workspaceId, (transaction) =>
      DrizzlePreparationChatRepository.openIn(transaction, props),
    );
  }

  /** `findOpen` inside a transaction the caller already holds. */
  static async openIn(
    transaction: Transaction,
    props: { workspaceId: string; objectiveId: string },
  ): Promise<PreparationChat | null> {
    const [open] = await transaction
      .select({ threadId: taskTable.threadId, taskId: taskTable.id })
      .from(taskTable)
      .where(
        and(
          eq(taskTable.workspaceId, props.workspaceId),
          eq(taskTable.preparationObjectiveId, props.objectiveId),
          inArray(taskTable.state, openTaskStates),
        ),
      );
    return open ?? null;
  }
}
