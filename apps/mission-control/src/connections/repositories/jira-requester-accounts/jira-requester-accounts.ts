import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import { connectionJiraCredentialTable } from '#src/connections/repositories/jira-sites/jira-sites-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

/** Which Jira account a person is on a site, as far as Dash knows. */
export interface JiraRequesterAccounts {
  /**
   * The account id of the person's own Jira connection for the site in the workspace, the oldest
   * when they added several, or null with none. Another member's connection is never read.
   */
  accountIdOf(props: {
    workspaceId: string;
    userId: string;
    site: string;
  }): Promise<string | null>;
}

const connectedJiraRequesterAccountsPropsSchema = z.object({
  database: z.custom<Database>(),
});

export class ConnectedJiraRequesterAccounts implements JiraRequesterAccounts {
  private readonly database: Database;

  constructor(
    props: z.input<typeof connectedJiraRequesterAccountsPropsSchema>,
  ) {
    this.database =
      connectedJiraRequesterAccountsPropsSchema.parse(props).database;
  }

  async accountIdOf(props: {
    workspaceId: string;
    userId: string;
    site: string;
  }): Promise<string | null> {
    const [row] = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select({ accountId: connectionTable.accountExternalId })
        .from(connectionJiraCredentialTable)
        .innerJoin(
          connectionTable,
          eq(connectionTable.id, connectionJiraCredentialTable.connectionId),
        )
        .where(
          and(
            eq(connectionJiraCredentialTable.workspaceId, props.workspaceId),
            eq(connectionJiraCredentialTable.connectedBy, props.userId),
            eq(connectionJiraCredentialTable.site, props.site),
          ),
        )
        .orderBy(asc(connectionJiraCredentialTable.createdAt))
        .limit(1),
    );
    return row?.accountId ?? null;
  }
}
