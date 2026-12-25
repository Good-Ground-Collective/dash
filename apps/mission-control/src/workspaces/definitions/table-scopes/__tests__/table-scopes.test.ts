import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import { MigratedTestDatabase } from '#src/platform/__tests__/support/migrated-test-database.ts';
import type { PostgresDatabase } from '#src/platform/services/database/database.ts';
import { databaseSchemaSchema } from '#src/workspaces/services/table-scope-check/database-schema.ts';
import { RegistryTableScopeCheck } from '#src/workspaces/services/table-scope-check/table-scope-check.ts';
import { tableScopes } from '#src/workspaces/definitions/table-scopes/table-scopes.ts';

const databaseUrl = inject('databaseUrl');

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
    const foreignKeys = await database.orm.execute(sql`
      select child.relname as "table", parent.relname as "parent",
        array_agg(attribute.attname::text) as "columns"
      from pg_constraint key
      join pg_class child on child.oid = key.conrelid
      join pg_class parent on parent.oid = key.confrelid
      join pg_attribute attribute
        on attribute.attrelid = key.conrelid and attribute.attnum = any(key.conkey)
      where key.contype = 'f'
        and child.relnamespace = 'public'::regnamespace
        and parent.relnamespace = 'public'::regnamespace
      group by key.oid, child.relname, parent.relname
    `);
    const schema = databaseSchemaSchema.parse({
      tables: tables.rows.map((row) => row['table']),
      columns: columns.rows,
      foreignKeys: foreignKeys.rows,
    });

    expect(
      new RegistryTableScopeCheck({ scopes: tableScopes }).problems(schema),
    ).toEqual([]);
  });
});
