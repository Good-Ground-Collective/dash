import { eq } from 'drizzle-orm';
import { z } from 'zod';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import { objectiveSyncTable } from '#src/objectives/repositories/objective-records/objective-records-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

/** Who a connection belongs to and what its reads have recorded about themselves. */
export interface ObjectiveSyncState {
  provider: string;
  /** Null once the person who made the connection is gone. */
  ownerUserId: string | null;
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
    const [row] = await this.database.orm
      .select({
        provider: connectionTable.provider,
        ownerUserId: connectionTable.connectedBy,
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
