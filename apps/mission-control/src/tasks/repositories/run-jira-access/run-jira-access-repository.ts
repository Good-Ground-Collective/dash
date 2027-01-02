import { and, eq } from 'drizzle-orm';
import { z } from 'zod';

import type { Database } from '#src/platform/services/database/database.ts';
import type { RunJiraAccess } from '#src/tasks/contracts/jira-run-credentials/run-jira-access.ts';
import type { BenchPlace } from '#src/tasks/contracts/task-operations.ts';
import { RunClaims } from '#src/tasks/definitions/run-claims/run-claims.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';

/** One claim of a bench on a task, and the Jira access its run is about to be given. */
export type RunJiraAccessRecord = BenchPlace & {
  taskId: string;
  claimId: string;
  access: RunJiraAccess;
  now: Date;
};

export interface RunJiraAccessRepository {
  /**
   * Keeps the access on the task, in place of any kept before, while `claimId` still holds it for
   * the bench. Rejects as `RunClaims.live` does otherwise, keeping nothing.
   */
  record(props: RunJiraAccessRecord): Promise<void>;
}

const drizzleRunJiraAccessRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** The task row is locked while its claim is checked, so a revocation can't come between. */
export class DrizzleRunJiraAccessRepository implements RunJiraAccessRepository {
  private readonly database: Database;

  constructor(
    props: z.input<typeof drizzleRunJiraAccessRepositoryPropsSchema>,
  ) {
    this.database =
      drizzleRunJiraAccessRepositoryPropsSchema.parse(props).database;
  }

  async record(props: RunJiraAccessRecord): Promise<void> {
    await this.database.inWorkspace(props.workspaceId, async (tx) => {
      const [row] = await tx
        .select()
        .from(taskTable)
        .where(
          and(
            eq(taskTable.id, props.taskId),
            eq(taskTable.workspaceId, props.workspaceId),
            eq(taskTable.serviceProfileId, props.benchId),
          ),
        )
        .for('update');
      RunClaims.live({ ...props, task: row });

      await tx
        .update(taskTable)
        .set({ jiraAccess: props.access })
        .where(eq(taskTable.id, props.taskId));
    });
  }
}
