import { and, eq } from 'drizzle-orm';
import { z } from 'zod';

import type { Database } from '#src/platform/services/database/database.ts';
import type { SessionStarters } from '#src/questions/repositories/session-starters/session-starters.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';

const drizzleSessionStartersPropsSchema = z.object({
  database: z.custom<Database>(),
});

/**
 * Reads a session's starter from the tasks of the bench that runs it, whatever state they are in: a retry and a follow-up are
 * rows of their own, which keep the `owner_user_id` of the work, and a resumed chat keeps its row. The bench reports the
 * session id, so tasks of one session that name different people name nobody.
 */
export class DrizzleSessionStarters implements SessionStarters {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzleSessionStartersPropsSchema>) {
    this.database = drizzleSessionStartersPropsSchema.parse(props).database;
  }

  async starterOf(props: {
    principalId: string;
    sessionId: string;
    workspaceId: string;
  }): Promise<string | null> {
    const [only, another] = await this.database.inWorkspace(
      props.workspaceId,
      (tx) =>
        tx
          .selectDistinct({ userId: taskTable.ownerUserId })
          .from(taskTable)
          .where(
            and(
              eq(taskTable.serviceProfileId, props.principalId),
              eq(taskTable.sessionId, props.sessionId),
              eq(taskTable.workspaceId, props.workspaceId),
            ),
          )
          .limit(2),
    );
    return another === undefined ? (only?.userId ?? null) : null;
  }
}
