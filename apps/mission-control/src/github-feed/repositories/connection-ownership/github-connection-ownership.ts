import { and, eq } from 'drizzle-orm';
import { z } from 'zod';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const ownershipPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** Who may edit the per-connection lists of a GitHub connection, such as its review bots and its ticket links. */
export interface GithubConnectionOwnership {
  /** Whether `userId` made the GitHub connection, whether it is an installation or a guest token. */
  madeBy(props: { connectionId: string; userId: string }): Promise<boolean>;
}

export class DrizzleGithubConnectionOwnership implements GithubConnectionOwnership {
  private readonly database: Database;

  constructor(props: z.input<typeof ownershipPropsSchema>) {
    this.database = ownershipPropsSchema.parse(props).database;
  }

  async madeBy(props: {
    connectionId: string;
    userId: string;
  }): Promise<boolean> {
    const rows = await this.database.orm
      .select({ id: connectionTable.id })
      .from(connectionTable)
      .where(
        and(
          eq(connectionTable.id, props.connectionId),
          eq(connectionTable.provider, 'github'),
          eq(connectionTable.connectedBy, props.userId),
        ),
      );
    return rows.length > 0;
  }
}
