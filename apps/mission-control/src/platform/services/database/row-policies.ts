import { sql } from 'drizzle-orm';
import { pgPolicy } from 'drizzle-orm/pg-core';

/** The row-level security policies that tables declare. */
export class RowPolicies {
  /**
   * The policy of a table whose rows each belong to one workspace: a role that the policy limits
   * reads and writes only the rows of the workspace its transaction names, and none when it names
   * none. `nullif` covers a pooled connection, where the setting reads as an empty string once an
   * earlier transaction has set it.
   */
  static workspaceRowPolicy(name: string) {
    return pgPolicy(name, {
      as: 'permissive',
      for: 'all',
      using: sql.raw(
        "workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid",
      ),
    });
  }
}
