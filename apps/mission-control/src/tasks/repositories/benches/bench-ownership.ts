import { and, eq } from 'drizzle-orm';

import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';

/** Which workspace a bench is of: the one its service account belongs to, which never changes. */
export class BenchOwnership {
  /** Whether the bench is of the workspace, so its members may set it up and choose it. Whether new work may be stored for it is `BenchAdmission`'s to say. */
  static async owns(props: {
    executor: DatabaseExecutor;
    workspaceId: string;
    benchId: string;
  }): Promise<boolean> {
    const [bench] = await props.executor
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
