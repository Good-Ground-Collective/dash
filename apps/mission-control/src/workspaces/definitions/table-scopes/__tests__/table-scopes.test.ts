import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import { MigratedTestDatabase } from '#src/platform/__tests__/support/migrated-test-database.ts';
import type { PostgresDatabase } from '#src/platform/services/database/database.ts';
import { ScopedSchema } from '#src/workspaces/__tests__/support/scope-check/scoped-schema.ts';
import {
  type DatabaseSchema,
  databaseSchemaSchema,
} from '#src/workspaces/services/table-scope-check/database-schema.ts';
import { RegistryTableScopeCheck } from '#src/workspaces/services/table-scope-check/table-scope-check.ts';
import { requestScopedTables } from '#src/workspaces/definitions/table-scopes/request-scoped-tables.ts';
import { tableScopes } from '#src/workspaces/definitions/table-scopes/table-scopes.ts';

const databaseUrl = inject('databaseUrl');

const workspaceTables = Object.entries(tableScopes)
  .filter(([, scope]) => scope.kind === 'workspace')
  .map(([table]) => table);

/** The public schema of a migrated database, as Postgres's catalogs tell it. */
class MigratedSchema {
  static async of(database: PostgresDatabase): Promise<DatabaseSchema> {
    const tables = await database.system.execute(sql`
      select c.relname as "table"
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind in ('r', 'p')
    `);
    const columns = await database.system.execute(sql`
      select table_name as "table", column_name as "column", is_nullable = 'NO' as "notNull"
      from information_schema.columns
      where table_schema = 'public'
    `);
    return databaseSchemaSchema.parse({
      tables: tables.rows.map((row) => row['table']),
      columns: columns.rows,
      ...(await MigratedSchema.keys(database)),
      ...(await MigratedSchema.rowSecurity(database)),
    });
  }

  private static async rowSecurity(database: PostgresDatabase) {
    const rowSecurity = await database.system.execute(sql`
      select relname as "table", relrowsecurity as enabled, relforcerowsecurity as forced
      from pg_class
      where relnamespace = 'public'::regnamespace and relkind in ('r', 'p')
    `);
    const policies = await database.system.execute(sql`
      select tablename as "table", policyname as name, cmd as command,
        qual as "using", with_check as "withCheck"
      from pg_policies
      where schemaname = 'public'
    `);
    return { rowSecurity: rowSecurity.rows, policies: policies.rows };
  }

  private static async keys(database: PostgresDatabase) {
    const primaryKeys = await database.system.execute(sql`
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
    const foreignKeys = await database.system.execute(sql`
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

describe('requestScopedTables', () => {
  it('lists every workspace and inherits table', () => {
    const owned = Object.entries(tableScopes)
      .filter(([, { kind }]) => kind === 'workspace' || kind === 'inherits')
      .map(([table]) => table);

    expect([...requestScopedTables].sort()).toEqual(owned.sort());
  });
});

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

  it('keeps each workspace table to one policy for every command', async () => {
    const { policies } = await MigratedSchema.of(database);

    for (const table of workspaceTables) {
      expect(
        policies.filter((policy) => policy.table === table),
        table,
      ).toEqual([ScopedSchema.policy(table)]);
    }
  });

  it('leads an index of each workspace table with workspace_id', async () => {
    const indexed = await database.system.execute(sql`
      select relation.relname as "table"
      from pg_index
      join pg_class relation on relation.oid = pg_index.indrelid
      join pg_attribute attribute
        on attribute.attrelid = pg_index.indrelid and attribute.attnum = pg_index.indkey[0]
      where relation.relnamespace = 'public'::regnamespace
        and attribute.attname = 'workspace_id'
        and pg_index.indpred is null
    `);

    expect(indexed.rows.map((row) => row['table'])).toEqual(
      expect.arrayContaining(workspaceTables),
    );
  });

  it('classes every table of the migrated database, and no other', async () => {
    const schema = await MigratedSchema.of(database);

    expect(
      new RegistryTableScopeCheck({ scopes: tableScopes }).problems(schema),
    ).toEqual([]);
  });
});
