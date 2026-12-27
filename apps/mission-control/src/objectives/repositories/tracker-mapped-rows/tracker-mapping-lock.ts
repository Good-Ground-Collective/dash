import { sql } from 'drizzle-orm';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import type { Transaction } from '#src/platform/services/database/database.ts';

/**
 * Keeps a workspace's reads and its mapping changes apart until the holding transaction ends.
 * Reads share it and a change has it alone, which also covers a connection's first read, whose
 * `objective_sync` row a change cannot see. Both sides take it before any such row, so the two
 * never wait on each other in a circle.
 */
export class TrackerMappingLock {
  static async share(props: {
    connectionId: string;
    transaction: Transaction;
  }): Promise<void> {
    await props.transaction.execute(
      sql`select pg_advisory_xact_lock_shared(hashtextextended('tracker-mapping:' || ${connectionTable.workspaceId}, 0)) from ${connectionTable} where ${connectionTable.id} = ${props.connectionId}`,
    );
  }

  static async claim(props: {
    workspaceId: string;
    transaction: Transaction;
  }): Promise<void> {
    await props.transaction.execute(
      sql`select pg_advisory_xact_lock(hashtextextended('tracker-mapping:' || ${props.workspaceId}::uuid, 0))`,
    );
  }
}
