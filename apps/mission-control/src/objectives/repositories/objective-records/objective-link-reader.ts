import { and, eq } from 'drizzle-orm';
import { z } from 'zod';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import { connectionPrecedence } from '#src/objectives/repositories/objective-records/connection-precedence.ts';
import {
  objectiveEpicTable,
  objectiveInitiativeTable,
  objectiveSyncTable,
} from '#src/objectives/repositories/objective-records/objective-records-table.ts';
import { readableConnection } from '#src/objectives/repositories/objective-records/readable-connection.ts';
import type {
  Database,
  DatabaseExecutor,
} from '#src/platform/services/database/database.ts';

const drizzleObjectiveLinkReaderPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** Where an initiative or epic lives in its tracker. */
export interface ObjectiveLink {
  level: 'initiative' | 'epic';
  url: string;
  /** The tracker of the connection that holds it. */
  provider: string;
}

export interface ObjectiveLinkReader {
  /**
   * The level, tracker URL and provider of the initiative or epic `nodeId`, if a readable
   * connection of the workspace has it, from the first in `connectionPrecedence` order. Null
   * otherwise.
   */
  linkFor(props: {
    workspaceId: string;
    nodeId: string;
  }): Promise<ObjectiveLink | null>;
}

export class DrizzleObjectiveLinkReader implements ObjectiveLinkReader {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzleObjectiveLinkReaderPropsSchema>) {
    this.database = drizzleObjectiveLinkReaderPropsSchema.parse(props).database;
  }

  async linkFor(props: {
    workspaceId: string;
    nodeId: string;
  }): Promise<ObjectiveLink | null> {
    return this.database.inWorkspace(props.workspaceId, async (tx) => {
      const epic = await this.storedIn(tx, objectiveEpicTable, props);
      if (epic !== null) {
        return { level: 'epic', ...epic };
      }
      const initiative = await this.storedIn(
        tx,
        objectiveInitiativeTable,
        props,
      );
      return initiative === null
        ? null
        : { level: 'initiative', ...initiative };
    });
  }

  private async storedIn(
    executor: DatabaseExecutor,
    table: typeof objectiveEpicTable | typeof objectiveInitiativeTable,
    props: { workspaceId: string; nodeId: string },
  ): Promise<Pick<ObjectiveLink, 'url' | 'provider'> | null> {
    const [row] = await executor
      .select({ url: table.url, provider: connectionTable.provider })
      .from(table)
      .innerJoin(connectionTable, eq(connectionTable.id, table.connectionId))
      .leftJoin(
        objectiveSyncTable,
        eq(objectiveSyncTable.connectionId, connectionTable.id),
      )
      .where(
        and(
          eq(connectionTable.workspaceId, props.workspaceId),
          readableConnection,
          eq(table.nodeId, props.nodeId),
        ),
      )
      .orderBy(...connectionPrecedence)
      .limit(1);
    return row ?? null;
  }
}
