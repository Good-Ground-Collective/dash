import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import {
  objectiveEpicTable,
  objectiveInitiativeTable,
} from '#src/objectives/repositories/objective-records/objective-records-table.ts';
import { readableConnection } from '#src/objectives/repositories/objective-records/readable-connection.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const drizzleObjectiveLinkReaderPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** Where an initiative or epic lives in its tracker. */
export interface ObjectiveLink {
  level: 'initiative' | 'epic';
  url: string;
}

export interface ObjectiveLinkReader {
  /** The level and tracker URL of the initiative or epic `nodeId`, if a readable connection `connectedBy` made has it. Null otherwise. */
  linkFor(props: {
    connectedBy: string;
    nodeId: string;
  }): Promise<ObjectiveLink | null>;
}

export class DrizzleObjectiveLinkReader implements ObjectiveLinkReader {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzleObjectiveLinkReaderPropsSchema>) {
    this.database = drizzleObjectiveLinkReaderPropsSchema.parse(props).database;
  }

  async linkFor(props: {
    connectedBy: string;
    nodeId: string;
  }): Promise<ObjectiveLink | null> {
    const epic = await this.urlIn(objectiveEpicTable, props);
    if (epic !== null) {
      return { level: 'epic', url: epic };
    }
    const initiative = await this.urlIn(objectiveInitiativeTable, props);
    return initiative === null
      ? null
      : { level: 'initiative', url: initiative };
  }

  private async urlIn(
    table: typeof objectiveEpicTable | typeof objectiveInitiativeTable,
    props: { connectedBy: string; nodeId: string },
  ): Promise<string | null> {
    const [row] = await this.database.orm
      .select({ url: table.url })
      .from(table)
      .innerJoin(connectionTable, eq(connectionTable.id, table.connectionId))
      .where(
        and(
          eq(connectionTable.connectedBy, props.connectedBy),
          readableConnection,
          eq(table.nodeId, props.nodeId),
        ),
      )
      .orderBy(asc(connectionTable.accountLogin))
      .limit(1);
    return row?.url ?? null;
  }
}
