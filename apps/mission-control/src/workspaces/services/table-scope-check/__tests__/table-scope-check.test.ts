import { describe, expect, it } from 'vitest';

import { SharedKeySchema } from '#src/workspaces/__tests__/support/shared-key-schema.ts';
import type { DatabaseSchema } from '#src/workspaces/services/table-scope-check/database-schema.ts';
import { RegistryTableScopeCheck } from '#src/workspaces/services/table-scope-check/table-scope-check.ts';
import type { TableScope } from '#src/workspaces/definitions/table-scopes/table-scope.ts';

const scoped = {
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

const migrated: DatabaseSchema = {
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
};

class ScopeCheckRun {
  static problems(
    scopes: Record<string, TableScope>,
    schema: DatabaseSchema = migrated,
  ): string[] {
    return new RegistryTableScopeCheck({ scopes }).problems(schema);
  }
}

describe('RegistryTableScopeCheck', () => {
  it('accepts a workspace table and the tables that inherit from it', () => {
    expect(ScopeCheckRun.problems(scoped)).toEqual([]);
  });

  it('reports a table the registry is missing', () => {
    expect(
      ScopeCheckRun.problems(scoped, {
        ...migrated,
        tables: [...migrated.tables, 'note'],
      }),
    ).toEqual(['note: the table has no entry in the registry']);
  });

  it('reports a registry entry that has no table', () => {
    expect(
      ScopeCheckRun.problems({ ...scoped, note: { kind: 'personal' } }),
    ).toEqual(['note: the registry entry has no table in the database']);
  });

  it('asks no columns of personal, system and pending tables', () => {
    expect(
      ScopeCheckRun.problems(
        {
          passkey: { kind: 'personal' },
          briefing: { kind: 'system' },
          task: { kind: 'pending', owner: 'Tasks' },
        },
        {
          tables: ['passkey', 'briefing', 'task'],
          columns: [],
          primaryKeys: [],
          foreignKeys: [],
        },
      ),
    ).toEqual([]);
  });
});

describe('RegistryTableScopeCheck scoping rules', () => {
  it.each([
    ['has no workspace_id', { columns: migrated.columns.slice(1) }],
    [
      'allows a null workspace_id',
      {
        columns: [
          { table: 'connection', column: 'workspace_id', notNull: false },
          ...migrated.columns.slice(1),
        ],
      },
    ],
    [
      'has no FK from workspace_id to workspace',
      { foreignKeys: migrated.foreignKeys.slice(1) },
    ],
  ])('reports a workspace table that %s', (_, change) => {
    expect(ScopeCheckRun.problems(scoped, { ...migrated, ...change })).toEqual([
      'connection: needs a NOT NULL workspace_id with an FK to workspace',
    ]);
  });
});

describe('RegistryTableScopeCheck inherited scopes', () => {
  it.each([
    [
      'allows null',
      [{ table: 'repository', column: 'connection_id', notNull: false }],
    ],
    ['the database does not describe', []],
  ])('reports an inherited scope whose column %s', (_, column) => {
    const others = migrated.columns.filter(
      ({ table }) => table !== 'repository',
    );

    expect(
      ScopeCheckRun.problems(scoped, {
        ...migrated,
        columns: [...others, ...column],
      }),
    ).toEqual(['repository: needs a NOT NULL connection_id']);
  });

  it('reports a parent the registry is missing', () => {
    const { connection: _, ...withoutConnection } = scoped;

    expect(ScopeCheckRun.problems(withoutConnection)).toEqual([
      'connection: the table has no entry in the registry',
      'repository: its parent connection is unclassed, not workspace or inherits',
    ]);
  });

  it.each([
    ['another column', { through: 'owner_id', parent: 'connection' }],
    ['another table', { through: 'connection_id', parent: 'workspace' }],
  ])(
    'reports an inherited scope whose FK is on %s',
    (_, { through, parent }) => {
      expect(
        ScopeCheckRun.problems({
          ...scoped,
          repository: { kind: 'inherits', through, parent },
        }),
      ).toEqual([`repository: needs an FK from ${through} to ${parent}`]);
    },
  );

  it.each([
    { kind: 'personal' },
    { kind: 'system' },
    { kind: 'pending', owner: 'Connections' },
  ] as const)('reports a $kind parent', (connection) => {
    expect(ScopeCheckRun.problems({ ...scoped, connection })).toEqual([
      `repository: its parent connection is ${connection.kind}, not workspace or inherits`,
    ]);
  });
});

describe('RegistryTableScopeCheck parent chains', () => {
  it('reports parents that only lead back to each other', () => {
    expect(
      ScopeCheckRun.problems(
        {
          ...scoped,
          repository: {
            kind: 'inherits',
            through: 'latest_release_id',
            parent: 'release',
          },
        },
        {
          ...migrated,
          columns: [
            ...migrated.columns,
            {
              table: 'repository',
              column: 'latest_release_id',
              notNull: true,
            },
          ],
          foreignKeys: [
            ...migrated.foreignKeys,
            {
              table: 'repository',
              columns: ['latest_release_id'],
              parent: 'release',
              referencedColumns: ['id'],
            },
          ],
        },
      ),
    ).toEqual([
      'repository: its parents never reach a workspace table',
      'release: its parents never reach a workspace table',
    ]);
  });
});

describe('RegistryTableScopeCheck shared-key parents', () => {
  it('accepts a column that points at the key the parent’s primary key points at', () => {
    expect(SharedKeySchema.problems(SharedKeySchema.with())).toEqual([]);
  });

  it.each([
    [
      'the parent’s primary key has another column too',
      { primaryKey: ['principal_id', 'workspace_id'] },
    ],
    [
      'the shared column is not the parent’s primary key',
      { primaryKey: ['id'] },
    ],
    ['the two point at different tables', { reference: { parent: 'team' } }],
    [
      'the two point at different columns',
      { reference: { referencedColumns: ['email'] } },
    ],
    [
      'the child’s foreign key has two columns',
      {
        reference: {
          columns: ['reference_id', 'kind'],
          referencedColumns: ['id', 'kind'],
        },
      },
    ],
    [
      'the parent’s foreign key has two columns',
      {
        principal: {
          columns: ['principal_id', 'kind'],
          referencedColumns: ['id', 'kind'],
        },
      },
    ],
  ])('refuses it when %s', (_, change) => {
    expect(SharedKeySchema.problems(SharedKeySchema.with(change))).toEqual([
      'key: needs an FK from reference_id to profile',
    ]);
  });

  it('refuses it when the column allows null', () => {
    expect(
      SharedKeySchema.problems(SharedKeySchema.with({ notNull: false })),
    ).toEqual(['key: needs a NOT NULL reference_id']);
  });
});
