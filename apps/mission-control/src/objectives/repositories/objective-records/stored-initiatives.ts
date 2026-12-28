import { eq } from 'drizzle-orm';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import { objectiveInitiativeTable } from '#src/objectives/repositories/objective-records/objective-records-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

/** Whether any reconcile has stored an initiative, in any status, for a connection of the workspace. */
export interface StoredInitiatives {
  anyInitiative(props: { workspaceId: string }): Promise<boolean>;
}

export class DrizzleStoredInitiatives implements StoredInitiatives {
  private readonly database: Database;

  constructor(props: { database: Database }) {
    this.database = props.database;
  }

  async anyInitiative(props: { workspaceId: string }): Promise<boolean> {
    const rows = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select({ nodeId: objectiveInitiativeTable.nodeId })
        .from(objectiveInitiativeTable)
        .innerJoin(
          connectionTable,
          eq(connectionTable.id, objectiveInitiativeTable.connectionId),
        )
        .where(eq(connectionTable.workspaceId, props.workspaceId))
        .limit(1),
    );
    return rows.length > 0;
  }
}
