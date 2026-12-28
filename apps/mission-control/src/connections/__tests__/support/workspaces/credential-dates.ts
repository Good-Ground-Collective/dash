import { eq } from 'drizzle-orm';

import type { connectionGithubGuestCredentialTable } from '#src/connections/repositories/github-guests/github-guests-table.ts';
import type { connectionJiraCredentialTable } from '#src/connections/repositories/jira-sites/jira-sites-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

/** Sets when stored credentials were added, so a test can choose which is older. */
export class CredentialDates {
  static async set(props: {
    database: Database;
    table:
      | typeof connectionGithubGuestCredentialTable
      | typeof connectionJiraCredentialTable;
    dates: Record<string, string>;
  }): Promise<void> {
    for (const [connectionId, date] of Object.entries(props.dates)) {
      await props.database.system
        .update(props.table)
        .set({ createdAt: new Date(date) })
        .where(eq(props.table.connectionId, connectionId));
    }
  }
}
