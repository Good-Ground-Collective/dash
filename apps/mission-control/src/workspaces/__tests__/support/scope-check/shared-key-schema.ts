import { ScopedSchema } from '#src/workspaces/__tests__/support/scope-check/scoped-schema.ts';
import type { TableScope } from '#src/workspaces/definitions/table-scopes/table-scope.ts';
import type { DatabaseSchema } from '#src/workspaces/services/table-scope-check/database-schema.ts';
import { RegistryTableScopeCheck } from '#src/workspaces/services/table-scope-check/table-scope-check.ts';

const sharedKeyScopes = {
  profile: { kind: 'workspace' },
  key: { kind: 'inherits', through: 'reference_id', parent: 'profile' },
} satisfies Record<string, TableScope>;

/** A `key` table that reaches its `profile` parent through an id both point at `user`, changed as a test says. */
export class SharedKeySchema {
  static readonly REFERENCE = {
    table: 'key',
    columns: ['reference_id'],
    parent: 'user',
    referencedColumns: ['id'],
  };

  static readonly PRINCIPAL = {
    table: 'profile',
    columns: ['principal_id'],
    parent: 'user',
    referencedColumns: ['id'],
  };

  static with(
    change: {
      primaryKey?: string[];
      reference?: Partial<typeof SharedKeySchema.REFERENCE>;
      principal?: Partial<typeof SharedKeySchema.PRINCIPAL>;
      notNull?: boolean;
    } = {},
  ): DatabaseSchema {
    return {
      tables: ['workspace', 'profile', 'key'],
      columns: [
        { table: 'profile', column: 'workspace_id', notNull: true },
        {
          table: 'key',
          column: 'reference_id',
          notNull: change.notNull ?? true,
        },
      ],
      primaryKeys: [
        { table: 'profile', columns: change.primaryKey ?? ['principal_id'] },
      ],
      foreignKeys: [
        {
          table: 'profile',
          columns: ['workspace_id'],
          parent: 'workspace',
          referencedColumns: ['id'],
        },
        { ...SharedKeySchema.REFERENCE, ...change.reference },
        { ...SharedKeySchema.PRINCIPAL, ...change.principal },
      ],
      rowSecurity: ['profile', 'key'].map((table) => ({
        table,
        enabled: true,
        forced: false,
      })),
      policies: [
        ScopedSchema.policy('profile'),
        ScopedSchema.policy('key', {
          using: ScopedSchema.inheritedExpression(
            'key',
            'reference_id',
            'profile',
          ),
        }),
      ],
    };
  }

  static problems(schema: DatabaseSchema): string[] {
    return new RegistryTableScopeCheck({
      scopes: { workspace: { kind: 'system' }, ...sharedKeyScopes },
      exemptions: [],
    }).problems(schema);
  }
}
