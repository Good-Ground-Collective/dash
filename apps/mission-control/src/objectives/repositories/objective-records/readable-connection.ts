import { and, eq, or, sql } from 'drizzle-orm';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import { connectionJiraCredentialTable } from '#src/connections/repositories/jira-sites/jira-sites-table.ts';
import { connectionProjectsTokenTable } from '#src/connections/repositories/projects-tokens/projects-tokens-table.ts';

/**
 * The connections Dash reads objectives from: an installation's of the provider's app, for an
 * organisation whose Projects the app can read and a personal account that holds a Projects
 * token (GitHub doesn't let its apps read Projects a personal account owns), and a Jira site a
 * person stored credentials for.
 */
export const readableConnection = or(
  and(
    eq(connectionTable.kind, 'owned'),
    or(
      eq(connectionTable.accountKind, 'organization'),
      and(
        eq(connectionTable.accountKind, 'user'),
        sql`exists (select 1 from ${connectionProjectsTokenTable} where ${connectionProjectsTokenTable.connectionId} = ${connectionTable.id})`,
      ),
    ),
  ),
  and(
    eq(connectionTable.kind, 'guest'),
    eq(connectionTable.provider, 'jira'),
    sql`exists (select 1 from ${connectionJiraCredentialTable} where ${connectionJiraCredentialTable.connectionId} = ${connectionTable.id})`,
  ),
);
