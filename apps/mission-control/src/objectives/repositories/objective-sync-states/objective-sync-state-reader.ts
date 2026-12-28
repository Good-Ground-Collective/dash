import { eq } from 'drizzle-orm';
import { z } from 'zod';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import { objectiveSyncTable } from '#src/objectives/repositories/objective-records/objective-records-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

/** The workspace a connection belongs to and what its reads have recorded about themselves. */
export interface ObjectiveSyncState {
  provider: string;
  workspaceId: string;
  lastError: string | null;
  rateLimitedUntil: Date | null;
}

export interface ObjectiveSyncStateReader {
  /**
   * The state of any connection, including one Dash can no longer read or has never read. Null
   * when the connection is gone.
   */
  stateOf(props: { connectionId: string }): Promise<ObjectiveSyncState | null>;
}

const drizzleObjectiveSyncStateReaderPropsSchema = z.object({
  database: z.custom<Database>(),
});

export class DrizzleObjectiveSyncStateReader implements ObjectiveSyncStateReader {
  private readonly database: Database;

  constructor(
    props: z.input<typeof drizzleObjectiveSyncStateReaderPropsSchema>,
  ) {
    this.database =
      drizzleObjectiveSyncStateReaderPropsSchema.parse(props).database;
  }

  async stateOf(props: {
    connectionId: string;
  }): Promise<ObjectiveSyncState | null> {
    const [row] = await this.database.system
      .select({
        provider: connectionTable.provider,
        workspaceId: connectionTable.workspaceId,
        lastError: objectiveSyncTable.lastError,
        rateLimitedUntil: objectiveSyncTable.rateLimitedUntil,
      })
      .from(connectionTable)
      .leftJoin(
        objectiveSyncTable,
        eq(objectiveSyncTable.connectionId, connectionTable.id),
      )
      .where(eq(connectionTable.id, props.connectionId));
    return row ?? null;
  }
}
