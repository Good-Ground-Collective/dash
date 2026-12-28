import { z } from 'zod';

import type { DatabaseSchema } from '#src/workspaces/services/table-scope-check/database-schema.ts';
import { rowSecurityExemptions } from '#src/workspaces/services/table-scope-check/row-security-exemptions.ts';
import {
  type TableScope,
  tableScopeSchema,
} from '#src/workspaces/definitions/table-scopes/table-scope.ts';

const tableScopeCheckPropsSchema = z.object({
  scopes: z.record(z.string(), tableScopeSchema),
  exemptions: z
    .array(z.string())
    .readonly()
    .default(rowSecurityExemptions)
    .describe('The `inherits` tables that may still lack a policy.'),
});

type InheritedScope = Extract<TableScope, { kind: 'inherits' }>;

export interface TableScopeCheck {
  /** Where the classed scopes and the database disagree, one line for each fault. */
  problems(schema: DatabaseSchema): string[];
}

export class RegistryTableScopeCheck implements TableScopeCheck {
  private readonly scopes: ReadonlyMap<string, TableScope>;

  private readonly exemptions: ReadonlySet<string>;

  constructor(props: z.input<typeof tableScopeCheckPropsSchema>) {
    const { scopes, exemptions } = tableScopeCheckPropsSchema.parse(props);
    this.scopes = new Map(Object.entries(scopes));
    this.exemptions = new Set(exemptions);
  }

  problems(schema: DatabaseSchema): string[] {
    const tables = new Set(schema.tables);

    const unclassed = schema.tables
      .filter((table) => !this.scopes.has(table))
      .map((table) => `${table}: the table has no entry in the registry`);
    const misclassed = [...this.scopes].flatMap(([table, scope]) => {
      if (!tables.has(table)) {
        return [`${table}: the registry entry has no table in the database`];
      }
      return [
        ...this.unmetRules(table, scope, schema),
        ...this.unmetRowSecurityRules(table, scope, schema),
      ];
    });
    const stale = [...this.exemptions].flatMap((table) =>
      this.staleExemption(table, schema),
    );

    return [...unclassed, ...misclassed, ...stale];
  }

  private unmetRules(
    table: string,
    scope: TableScope,
    schema: DatabaseSchema,
  ): string[] {
    if (scope.kind === 'workspace') {
      return this.unmetWorkspaceRules(table, schema);
    }
    if (scope.kind === 'inherits') {
      return this.unmetInheritanceRules(table, scope, schema);
    }
    return [];
  }

  private unmetWorkspaceRules(table: string, schema: DatabaseSchema): string[] {
    const required = this.isRequired(schema, table, 'workspace_id');
    const referenced = this.hasForeignKey(
      schema,
      table,
      'workspace_id',
      'workspace',
    );
    return required && referenced
      ? []
      : [`${table}: needs a NOT NULL workspace_id with an FK to workspace`];
  }

  private unmetInheritanceRules(
    table: string,
    { through, parent }: InheritedScope,
    schema: DatabaseSchema,
  ): string[] {
    if (
      !this.hasForeignKey(schema, table, through, parent) &&
      !this.sharesParentKey(schema, table, through, parent)
    ) {
      return [`${table}: needs an FK from ${through} to ${parent}`];
    }
    if (!this.isRequired(schema, table, through)) {
      return [`${table}: needs a NOT NULL ${through}`];
    }

    const parentKind = this.scopes.get(parent)?.kind;
    if (parentKind !== 'workspace' && parentKind !== 'inherits') {
      return [
        `${table}: its parent ${parent} is ${parentKind ?? 'unclassed'}, not workspace or inherits`,
      ];
    }

    return this.circlesBack(table)
      ? [`${table}: its parents never reach a workspace table`]
      : [];
  }

  private unmetRowSecurityRules(
    table: string,
    { kind }: TableScope,
    schema: DatabaseSchema,
  ): string[] {
    const security = schema.rowSecurity.find((fact) => fact.table === table);
    const forced = security?.forced
      ? [`${table}: row level security must not be forced`]
      : [];

    if (kind === 'personal' || kind === 'system') {
      return security?.enabled
        ? [
            ...forced,
            `${table}: a ${kind} table must not have row level security`,
          ]
        : forced;
    }
    if (kind === 'inherits' && this.exemptions.has(table)) {
      return forced;
    }

    const policies = schema.policies.filter((policy) => policy.table === table);
    const disabled = security?.enabled
      ? []
      : [`${table}: needs row level security enabled`];
    const unprotected =
      policies.length > 0
        ? []
        : [`${table}: needs a row level security policy`];
    const unscoped =
      kind === 'workspace' ? this.unscopedPolicies(table, policies) : [];

    return [...forced, ...disabled, ...unprotected, ...unscoped];
  }

  /**
   * Permissive policies add up, so one that ignores the workspace opens the table however strict
   * the others are: every policy of a workspace table has to name it.
   */
  private unscopedPolicies(
    table: string,
    policies: DatabaseSchema['policies'],
  ): string[] {
    return policies
      .filter(({ using, withCheck }) => {
        const expressions = [using, withCheck].filter(
          (expression) => expression !== null,
        );
        return (
          expressions.length === 0 ||
          !expressions.every((expression) => this.namesWorkspace(expression))
        );
      })
      .map(
        ({ name }) =>
          `${table}: its policy ${name} must reference workspace_id and app.workspace_id`,
      );
  }

  /** Whether the expression compares `workspace_id` with the `app.workspace_id` setting. */
  private namesWorkspace(expression: string): boolean {
    return (
      /(?<!app\.)\bworkspace_id\b/.test(expression) &&
      expression.includes('app.workspace_id')
    );
  }

  private staleExemption(table: string, schema: DatabaseSchema): string[] {
    const kind = this.scopes.get(table)?.kind;
    if (kind !== 'inherits') {
      return [
        `${table}: is exempt from row level security but is ${kind ?? 'unclassed'}, not inherits`,
      ];
    }
    return schema.policies.some((policy) => policy.table === table)
      ? [`${table}: is exempt from row level security but already has a policy`]
      : [];
  }

  private isRequired(
    schema: DatabaseSchema,
    table: string,
    column: string,
  ): boolean {
    return schema.columns.some(
      (fact) => fact.table === table && fact.column === column && fact.notNull,
    );
  }

  private hasForeignKey(
    schema: DatabaseSchema,
    table: string,
    column: string,
    parent: string,
  ): boolean {
    return schema.foreignKeys.some(
      (key) =>
        key.table === table &&
        key.parent === parent &&
        key.columns.includes(column),
    );
  }

  /** Whether `through` names a parent row without pointing at the parent table: the parent's entire primary key is one column, and that column and `through` are each a foreign key, alone, to the same column of a third table. The database does not guarantee such a parent row exists, so a row with no parent row belongs to no workspace. */
  private sharesParentKey(
    schema: DatabaseSchema,
    table: string,
    through: string,
    parent: string,
  ): boolean {
    const primaryKey = schema.primaryKeys.find((key) => key.table === parent);
    const [parentColumn, ...rest] = primaryKey?.columns ?? [];
    if (parentColumn === undefined || rest.length > 0) {
      return false;
    }

    const parentTargets = new Set(
      this.soleColumnTargets(schema, parent, parentColumn),
    );
    return this.soleColumnTargets(schema, table, through).some((target) =>
      parentTargets.has(target),
    );
  }

  /** The `table.column` each single-column foreign key on `column` points at. */
  private soleColumnTargets(
    schema: DatabaseSchema,
    table: string,
    column: string,
  ): string[] {
    return schema.foreignKeys
      .filter(
        (key) =>
          key.table === table &&
          key.columns.length === 1 &&
          key.columns[0] === column,
      )
      .map((key) => `${key.parent}.${key.referencedColumns.join()}`);
  }

  /** Whether the chain of parents above `table` loops, so that none of them names a workspace. */
  private circlesBack(table: string): boolean {
    const visited = new Set<string>();
    let current = table;
    let scope = this.scopes.get(current);
    while (scope?.kind === 'inherits' && !visited.has(current)) {
      visited.add(current);
      current = scope.parent;
      scope = this.scopes.get(current);
    }
    return visited.has(current);
  }
}
