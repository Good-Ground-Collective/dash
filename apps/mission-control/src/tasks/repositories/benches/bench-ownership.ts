import { and, eq, type SQL } from 'drizzle-orm';

import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

/** Whose a bench is: the workspace its service account belongs to, and the person who paired it. Neither ever changes. */
export class BenchOwnership {
  /** Whether the bench is of the workspace, so the workspace's work may be queued to it. */
  static async owns(props: {
    database: Database;
    workspaceId: string;
    benchId: string;
  }): Promise<boolean> {
    return BenchOwnership.exists(
      props,
      eq(serviceProfileTable.workspaceId, props.workspaceId),
    );
  }

  /** Whether the person paired the bench, in any workspace, which is who may choose settings for it. */
  static async isPairedBy(props: {
    database: Database;
    ownerUserId: string;
    benchId: string;
  }): Promise<boolean> {
    return BenchOwnership.exists(
      props,
      eq(serviceProfileTable.ownerUserId, props.ownerUserId),
    );
  }

  private static async exists(
    props: { database: Database; benchId: string },
    held: SQL,
  ): Promise<boolean> {
    const [bench] = await props.database.orm
      .select({ id: serviceProfileTable.principalId })
      .from(serviceProfileTable)
      .where(and(eq(serviceProfileTable.principalId, props.benchId), held));
    return bench !== undefined;
  }
}
