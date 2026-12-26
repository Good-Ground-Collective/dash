import { and, eq } from 'drizzle-orm';

import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

/** Which workspace a bench is of: the one its service account belongs to, which never changes. */
export class BenchOwnership {
  /** Whether the bench is of the workspace, so the workspace's work may be queued to it and its members may set it up. */
  static async owns(props: {
    database: Database;
    workspaceId: string;
    benchId: string;
  }): Promise<boolean> {
    const [bench] = await props.database.orm
      .select({ id: serviceProfileTable.principalId })
      .from(serviceProfileTable)
      .where(
        and(
          eq(serviceProfileTable.principalId, props.benchId),
          eq(serviceProfileTable.workspaceId, props.workspaceId),
        ),
      );
    return bench !== undefined;
  }
}
