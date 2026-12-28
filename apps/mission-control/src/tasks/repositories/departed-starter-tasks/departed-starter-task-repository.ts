import { and, asc, eq, inArray, notExists, sql } from 'drizzle-orm';
import { z } from 'zod';

import type { Database } from '#src/platform/services/database/database.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import { openTaskStates } from '#src/tasks/definitions/task-states/task-states.ts';
import { TaskRows } from '#src/tasks/repositories/tasks/task-rows.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';
import { workspaceMemberTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';
import type { Departure } from '#src/workspaces/services/membership-changes/membership-changes.ts';

const drizzleDepartedStarterTaskRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export interface DepartedStarterTaskRepository {
  /** The unended tasks whose starter is not a member of the task's workspace, oldest first: every such task, or those of the people and workspace in `departure`. */
  listOpen(props: { departure?: Departure | undefined }): Promise<Task[]>;
}

export class DrizzleDepartedStarterTaskRepository implements DepartedStarterTaskRepository {
  private readonly database: Database;

  constructor(
    props: z.input<typeof drizzleDepartedStarterTaskRepositoryPropsSchema>,
  ) {
    this.database =
      drizzleDepartedStarterTaskRepositoryPropsSchema.parse(props).database;
  }

  async listOpen(props: {
    departure?: Departure | undefined;
  }): Promise<Task[]> {
    const { departure } = props;
    const membership = this.database.system
      .select({ one: sql`1` })
      .from(workspaceMemberTable)
      .where(
        and(
          eq(workspaceMemberTable.workspaceId, taskTable.workspaceId),
          eq(workspaceMemberTable.userId, taskTable.ownerUserId),
        ),
      );

    const rows = await this.database.system
      .select()
      .from(taskTable)
      .where(
        and(
          inArray(taskTable.state, openTaskStates),
          notExists(membership),
          departure && eq(taskTable.workspaceId, departure.workspaceId),
          departure && inArray(taskTable.ownerUserId, [...departure.userIds]),
        ),
      )
      .orderBy(asc(taskTable.queuedAt));
    return rows.map((row) => TaskRows.task(row));
  }
}
