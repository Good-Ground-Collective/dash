import type { TableScope } from '#src/workspaces/definitions/table-scopes/table-scope.ts';
import type { DatabaseSchema } from '#src/workspaces/services/table-scope-check/database-schema.ts';
import { RegistryTableScopeCheck } from '#src/workspaces/services/table-scope-check/table-scope-check.ts';

/** A `connection` of a workspace, its repositories and their releases, scoped and secured. */
export class ScopedSchema {
  static readonly SCOPES = {
    workspace: { kind: 'system' },
    connection: { kind: 'workspace' },
    repository: {
      kind: 'inherits',
      through: 'connection_id',
      parent: 'connection',
    },
    release: {
      kind: 'inherits',
      through: 'repository_id',
      parent: 'repository',
    },
  } satisfies Record<string, TableScope>;

  /** A policy expression as Postgres prints the workspace policy back. */
  static readonly WORKSPACE_EXPRESSION =
    "(workspace_id = (NULLIF(current_setting('app.workspace_id'::text, true), ''::text))::uuid)";

  static readonly MIGRATED: DatabaseSchema = {
    tables: ['workspace', 'connection', 'repository', 'release'],
    columns: [
      { table: 'connection', column: 'workspace_id', notNull: true },
      { table: 'repository', column: 'connection_id', notNull: true },
      { table: 'release', column: 'repository_id', notNull: true },
    ],
    primaryKeys: [],
    foreignKeys: [
      {
        table: 'connection',
        columns: ['workspace_id'],
        parent: 'workspace',
        referencedColumns: ['id'],
      },
      {
        table: 'repository',
        columns: ['connection_id'],
        parent: 'connection',
        referencedColumns: ['id'],
      },
      {
        table: 'release',
        columns: ['repository_id'],
        parent: 'repository',
        referencedColumns: ['id'],
      },
    ],
    rowSecurity: ['connection', 'repository', 'release'].map((table) => ({
      table,
      enabled: true,
      forced: false,
    })),
    policies: ['connection', 'repository', 'release'].map((table) =>
      ScopedSchema.policy(table),
    ),
  };

  static policy(
    table: string,
    change: Partial<DatabaseSchema['policies'][number]> = {},
  ): DatabaseSchema['policies'][number] {
    return {
      table,
      name: `${table}_workspace`,
      command: 'ALL',
      using: ScopedSchema.WORKSPACE_EXPRESSION,
      withCheck: null,
      ...change,
    };
  }

  /** `MIGRATED` with no row-level security and no policy on `table`. */
  static unsecured(table: string): DatabaseSchema {
    const { rowSecurity, policies } = ScopedSchema.MIGRATED;
    return {
      ...ScopedSchema.MIGRATED,
      rowSecurity: rowSecurity.filter((fact) => fact.table !== table),
      policies: policies.filter((policy) => policy.table !== table),
    };
  }

  static problems(
    scopes: Record<string, TableScope>,
    schema: DatabaseSchema = ScopedSchema.MIGRATED,
    exemptions: string[] = [],
  ): string[] {
    return new RegistryTableScopeCheck({ scopes, exemptions }).problems(schema);
  }
}
