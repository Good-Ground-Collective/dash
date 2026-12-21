import { and, eq } from 'drizzle-orm';

import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

/** Whose a bench is. A bench belongs to the person who owns its service account, and that owner never changes. */
export class BenchOwnership {
  static async owns(props: {
    database: Database;
    ownerUserId: string;
    benchId: string;
  }): Promise<boolean> {
    const [bench] = await props.database.orm
      .select({ id: serviceProfileTable.principalId })
      .from(serviceProfileTable)
      .where(
        and(
          eq(serviceProfileTable.principalId, props.benchId),
          eq(serviceProfileTable.ownerUserId, props.ownerUserId),
        ),
      );
    return bench !== undefined;
  }
}
