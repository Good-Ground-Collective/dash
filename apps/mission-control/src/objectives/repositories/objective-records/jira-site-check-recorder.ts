import { eq, sql } from 'drizzle-orm';

import { connectionJiraCredentialTable } from '#src/connections/repositories/jira-sites/jira-sites-table.ts';
import type { Transaction } from '#src/platform/services/replaced-rows/replaced-rows.ts';

/** The Jira bookkeeping of a replace: runs inside its transaction. */
export class JiraSiteCheckRecorder {
  /** A good read of a Jira site proves its credentials still work, so the site's "checked" time follows it and the two never disagree. It never moves back, and a connection with no Jira credential is left alone. */
  static async record(props: {
    transaction: Transaction;
    connectionId: string;
    syncedAt: Date;
  }): Promise<void> {
    await props.transaction
      .update(connectionJiraCredentialTable)
      .set({
        checkedAt: sql`greatest(${connectionJiraCredentialTable.checkedAt}, ${props.syncedAt.toISOString()}::timestamptz)`,
      })
      .where(
        eq(connectionJiraCredentialTable.connectionId, props.connectionId),
      );
  }
}
