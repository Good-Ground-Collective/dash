import { eq } from 'drizzle-orm';
import { z } from 'zod';

import type { DependencyRecord } from '#src/objectives/contracts/objective-records.ts';
import { objectiveDependencyTable } from '#src/objectives/repositories/objective-dependencies/objective-dependencies-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

export interface ObjectiveDependencyReader {
  /**
   * The blocked-by edges between the tickets of the connection, as the last good read found
   * them. A connection of another workspace has none.
   */
  edgesFor(props: {
    workspaceId: string;
    connectionId: string;
  }): Promise<DependencyRecord[]>;
}

const drizzleObjectiveDependencyReaderPropsSchema = z.object({
  database: z.custom<Database>(),
});

export class DrizzleObjectiveDependencyReader implements ObjectiveDependencyReader {
  private readonly database: Database;

  constructor(
    props: z.input<typeof drizzleObjectiveDependencyReaderPropsSchema>,
  ) {
    this.database =
      drizzleObjectiveDependencyReaderPropsSchema.parse(props).database;
  }

  async edgesFor(props: {
    workspaceId: string;
    connectionId: string;
  }): Promise<DependencyRecord[]> {
    return this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select({
          ticketNodeId: objectiveDependencyTable.ticketNodeId,
          blockedByNodeId: objectiveDependencyTable.blockedByNodeId,
        })
        .from(objectiveDependencyTable)
        .where(eq(objectiveDependencyTable.connectionId, props.connectionId)),
    );
  }
}
