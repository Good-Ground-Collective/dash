import { describe, expect, it } from 'vitest';

import { InheritedPolicyCases } from '#src/workspaces/__tests__/support/scope-check/inherited-policy-cases.ts';
import { PolicyExpressionCases } from '#src/workspaces/__tests__/support/scope-check/policy-expression-cases.ts';
import { ScopedSchema } from '#src/workspaces/__tests__/support/scope-check/scoped-schema.ts';
import { SharedKeyCases } from '#src/workspaces/__tests__/support/scope-check/shared-key-cases.ts';

const { MIGRATED: migrated, SCOPES: scoped } = ScopedSchema;

describe('RegistryTableScopeCheck', () => {
  it('accepts a workspace table and the tables that inherit from it', () => {
    expect(ScopedSchema.problems(scoped)).toEqual([]);
  });

  it('reports a table the registry is missing', () => {
    const tables = [...migrated.tables, 'note'];

    expect(ScopedSchema.problems(scoped, { ...migrated, tables })).toEqual([
      'note: the table has no entry in the registry',
    ]);
  });

  it('reports a registry entry that has no table', () => {
    expect(
      ScopedSchema.problems({
        ...scoped,
        note: { kind: 'personal' },
      }),
    ).toEqual(['note: the registry entry has no table in the database']);
  });

  it('asks no columns of personal and system tables', () => {
    expect(
      ScopedSchema.problems(
        {
          passkey: { kind: 'personal' },
          briefing: { kind: 'system' },
        },
        {
          tables: ['passkey', 'briefing'],
          columns: [],
          primaryKeys: [],
          foreignKeys: [],
          rowSecurity: [],
          policies: [],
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
    expect(ScopedSchema.problems(scoped, { ...migrated, ...change })).toEqual([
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
      ScopedSchema.problems(scoped, {
        ...migrated,
        columns: [...others, ...column],
      }),
    ).toEqual(['repository: needs a NOT NULL connection_id']);
  });

  it('reports a parent the registry is missing', () => {
    const { connection: _, ...withoutConnection } = scoped;

    expect(ScopedSchema.problems(withoutConnection)).toEqual([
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
        ScopedSchema.problems({
          ...scoped,
          repository: { kind: 'inherits', through, parent },
        }),
      ).toEqual([
        `repository: needs an FK from ${through} to ${parent}`,
        `repository: its policy repository_workspace must reference ${through} and ${parent}`,
      ]);
    },
  );

  it.each([{ kind: 'personal' }, { kind: 'system' }] as const)(
    'reports a $kind parent',
    (connection) => {
      expect(
        ScopedSchema.problems(
          { ...scoped, connection },
          ScopedSchema.unsecured('connection'),
        ),
      ).toEqual([
        `repository: its parent connection is ${connection.kind}, not workspace or inherits`,
      ]);
    },
  );
});

describe('RegistryTableScopeCheck parent chains', () => {
  it('reports parents that only lead back to each other', () => {
    expect(
      ScopedSchema.problems(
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
      'repository: its policy repository_workspace must reference latest_release_id and release',
      'release: its parents never reach a workspace table',
    ]);
  });
});

describe('RegistryTableScopeCheck shared-key parents', () => {
  SharedKeyCases.define();
});

describe('RegistryTableScopeCheck row-level security', () => {
  it.each(['connection', 'repository'])(
    'reports %s without row level security enabled',
    (table) => {
      const rowSecurity = migrated.rowSecurity.map((fact) =>
        fact.table === table ? { ...fact, enabled: false } : fact,
      );

      expect(
        ScopedSchema.problems(scoped, { ...migrated, rowSecurity }),
      ).toEqual([`${table}: needs row level security enabled`]);
    },
  );

  it.each(['connection', 'repository'])(
    'reports %s without a policy',
    (table) => {
      const policies = migrated.policies.filter(
        (policy) => policy.table !== table,
      );

      expect(ScopedSchema.problems(scoped, { ...migrated, policies })).toEqual([
        `${table}: needs a row level security policy`,
      ]);
    },
  );

  it.each(['connection', 'release', 'workspace'])(
    'reports %s when it is FORCEd',
    (table) => {
      const rowSecurity = [
        ...migrated.rowSecurity.filter((fact) => fact.table !== table),
        { table, enabled: table !== 'workspace', forced: true },
      ];

      expect(
        ScopedSchema.problems(scoped, { ...migrated, rowSecurity }),
      ).toEqual([`${table}: row level security must not be forced`]);
    },
  );
});

describe('RegistryTableScopeCheck policy rules', () => {
  it.each([
    ['ignores the workspace', { using: 'true' }],
    [
      'compares another column with the setting',
      { using: "(id = current_setting('app.workspace_id'::text))" },
    ],
    [
      'compares workspace_id with something else',
      { using: '(workspace_id = id)' },
    ],
    ['lets any new row in', { withCheck: 'true' }],
  ])('reports a workspace table whose second policy %s', (_, change) => {
    const open = ScopedSchema.policy('connection', { name: 'open', ...change });

    expect(
      ScopedSchema.problems(scoped, {
        ...migrated,
        policies: [...migrated.policies, open],
      }),
    ).toEqual([
      'connection: its policy open must reference workspace_id and app.workspace_id',
    ]);
  });

  PolicyExpressionCases.define();
  InheritedPolicyCases.define();

  it.each(['personal', 'system'] as const)(
    'reports a %s table with row level security',
    (kind) => {
      expect(
        ScopedSchema.problems(
          { ...scoped, workspace: { kind } },
          {
            ...migrated,
            rowSecurity: [
              ...migrated.rowSecurity,
              { table: 'workspace', enabled: true, forced: false },
            ],
          },
        ),
      ).toEqual([
        `workspace: a ${kind} table must not have row level security`,
      ]);
    },
  );
});

describe('RegistryTableScopeCheck exemptions', () => {
  it('asks no row level security of an exempt table', () => {
    expect(
      ScopedSchema.problems(scoped, ScopedSchema.unsecured('release'), [
        'release',
      ]),
    ).toEqual([]);
  });

  it('reports an exempt table that already has a policy', () => {
    expect(ScopedSchema.problems(scoped, migrated, ['release'])).toEqual([
      'release: is exempt from row level security but already has a policy',
    ]);
  });

  it.each([
    ['connection', 'workspace'],
    ['workspace', 'system'],
    ['note', 'unclassed'],
  ])('reports the exempt table %s, which is %s', (table, kind) => {
    expect(ScopedSchema.problems(scoped, migrated, [table])).toEqual([
      `${table}: is exempt from row level security but is ${kind}, not inherits`,
    ]);
  });
});
