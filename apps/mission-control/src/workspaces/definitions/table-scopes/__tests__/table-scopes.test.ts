import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import { MigratedTestDatabase } from '#src/platform/__tests__/support/migrated-test-database.ts';
import type { PostgresDatabase } from '#src/platform/services/database/database.ts';
import {
  type DatabaseSchema,
  databaseSchemaSchema,
} from '#src/workspaces/services/table-scope-check/database-schema.ts';
import { RegistryTableScopeCheck } from '#src/workspaces/services/table-scope-check/table-scope-check.ts';
import { tableScopes } from '#src/workspaces/definitions/table-scopes/table-scopes.ts';

const databaseUrl = inject('databaseUrl');

/** The public schema of a migrated database, as Postgres's catalogs tell it. */
class MigratedSchema {
  static async of(database: PostgresDatabase): Promise<DatabaseSchema> {
    const tables = await database.orm.execute(sql`
      select c.relname as "table"
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind in ('r', 'p')
    `);
    const columns = await database.orm.execute(sql`
      select table_name as "table", column_name as "column", is_nullable = 'NO' as "notNull"
      from information_schema.columns
      where table_schema = 'public'
    `);
    return databaseSchemaSchema.parse({
      tables: tables.rows.map((row) => row['table']),
      columns: columns.rows,
      ...(await MigratedSchema.keys(database)),
    });
  }

  private static async keys(database: PostgresDatabase) {
    const primaryKeys = await database.orm.execute(sql`
      select relation.relname as "table",
        array_agg(attribute.attname::text) as "columns"
      from pg_constraint key
      join pg_class relation on relation.oid = key.conrelid
      join pg_attribute attribute
        on attribute.attrelid = key.conrelid and attribute.attnum = any(key.conkey)
      where key.contype = 'p'
        and relation.relnamespace = 'public'::regnamespace
      group by key.oid, relation.relname
    `);
    const foreignKeys = await database.orm.execute(sql`
      select child.relname as "table", parent.relname as "parent",
        array_agg(attribute.attname::text order by pair.position) as "columns",
        array_agg(referenced.attname::text order by pair.position) as "referencedColumns"
      from pg_constraint key
      join pg_class child on child.oid = key.conrelid
      join pg_class parent on parent.oid = key.confrelid
      cross join lateral unnest(key.conkey, key.confkey)
        with ordinality as pair(child_column, parent_column, position)
      join pg_attribute attribute
        on attribute.attrelid = key.conrelid and attribute.attnum = pair.child_column
      join pg_attribute referenced
        on referenced.attrelid = key.confrelid and referenced.attnum = pair.parent_column
      where key.contype = 'f'
        and child.relnamespace = 'public'::regnamespace
        and parent.relnamespace = 'public'::regnamespace
      group by key.oid, child.relname, parent.relname
    `);
    return { primaryKeys: primaryKeys.rows, foreignKeys: foreignKeys.rows };
  }
}

describe.skipIf(databaseUrl === null)('tableScopes', () => {
  let database: PostgresDatabase;
  beforeAll(async () => {
    database = await MigratedTestDatabase.open({
      serverUrl: databaseUrl ?? '',
      name: 'dash_test_table_scopes',
    });
  });
  afterAll(async () => {
    await database.close();
  });

  it('classes every table of the migrated database, and no other', async () => {
    const schema = await MigratedSchema.of(database);

    expect(
      new RegistryTableScopeCheck({ scopes: tableScopes }).problems(schema),
    ).toEqual([]);
  });
});
