import { sql } from 'drizzle-orm';
import { type AnyPgColumn, pgPolicy, type PgTable } from 'drizzle-orm/pg-core';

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

  /**
   * The policy of a table whose rows belong to the workspace of a parent row: a role that the
   * policy limits reads and writes only rows whose `through` column names a parent row of the
   * transaction's workspace. With no `WITH CHECK` of its own, `USING` also checks each inserted or
   * updated row, which a foreign key cannot do because its lookup is not limited by row-level
   * security.
   */
  static inheritedRowPolicy(
    name: string,
    {
      through,
      parent,
      parentKey,
    }: { through: AnyPgColumn; parent: PgTable; parentKey: AnyPgColumn },
  ) {
    return pgPolicy(name, {
      as: 'permissive',
      for: 'all',
      using: sql`EXISTS (SELECT 1 FROM ${parent} p WHERE p.${sql.identifier(parentKey.name)} = ${through} AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid)`,
    });
  }

  /**
   * The policy of a table whose parent has no `workspace_id` of its own and inherits its workspace
   * in turn: a row passes when its `through` column names a parent row that the parent's own
   * policy lets the role see. It holds only while the parent keeps row-level security.
   */
  static nestedRowPolicy(
    name: string,
    {
      through,
      parent,
      parentKey,
    }: { through: AnyPgColumn; parent: PgTable; parentKey: AnyPgColumn },
  ) {
    return pgPolicy(name, {
      as: 'permissive',
      for: 'all',
      using: sql`EXISTS (SELECT 1 FROM ${parent} p WHERE p.${sql.identifier(parentKey.name)} = ${through})`,
    });
  }
}
