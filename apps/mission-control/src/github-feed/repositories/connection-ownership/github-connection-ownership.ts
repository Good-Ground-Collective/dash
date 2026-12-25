import { and, eq } from 'drizzle-orm';
import { z } from 'zod';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const ownershipPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** Which workspace a GitHub connection belongs to, which gates its per-connection lists, such as its review bots and its ticket links. */
export interface GithubConnectionOwnership {
  /** Whether the GitHub connection is one of the workspace's, whether it is an installation or a guest token. */
  inWorkspace(props: {
    connectionId: string;
    workspaceId: string;
  }): Promise<boolean>;
}

export class DrizzleGithubConnectionOwnership implements GithubConnectionOwnership {
  private readonly database: Database;

  constructor(props: z.input<typeof ownershipPropsSchema>) {
    this.database = ownershipPropsSchema.parse(props).database;
  }

  async inWorkspace(props: {
    connectionId: string;
    workspaceId: string;
  }): Promise<boolean> {
    const rows = await this.database.orm
      .select({ id: connectionTable.id })
      .from(connectionTable)
      .where(
        and(
          eq(connectionTable.id, props.connectionId),
          eq(connectionTable.provider, 'github'),
          eq(connectionTable.workspaceId, props.workspaceId),
        ),
      );
    return rows.length > 0;
  }
}
