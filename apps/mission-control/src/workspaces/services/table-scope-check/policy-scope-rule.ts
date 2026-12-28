import type { TableScope } from '#src/workspaces/definitions/table-scopes/table-scope.ts';
import type { DatabaseSchema } from '#src/workspaces/services/table-scope-check/database-schema.ts';

type Policies = DatabaseSchema['policies'];

export interface PolicyScopeRule {
  /**
   * The policies on `table` that do not keep to the workspace, one line for each. Permissive
   * policies add up, so one that ignores the workspace opens the table however strict the others
   * are: every expression of every policy has to keep to it. A workspace table's names the
   * workspace itself, and an `inherits` table's reaches it through the parent row.
   */
  problems(table: string, scope: TableScope, policies: Policies): string[];
}

export class ExpressionPolicyScopeRule implements PolicyScopeRule {
  problems(table: string, scope: TableScope, policies: Policies): string[] {
    if (scope.kind === 'workspace') {
      return this.policiesFailing(policies, (expression) =>
        this.namesWorkspace(expression),
      ).map(
        (name) =>
          `${table}: its policy ${name} must reference workspace_id and app.workspace_id`,
      );
    }
    if (scope.kind === 'inherits') {
      const { through, parent } = scope;
      return this.policiesFailing(policies, (expression) =>
        this.reachesParent(expression, { table, through, parent }),
      ).map(
        (name) =>
          `${table}: its policy ${name} must reference ${through} and ${parent}`,
      );
    }
    return [];
  }

  /**
   * The names of the policies with no expression, or with one that does not `keep` to the
   * workspace.
   */
  private policiesFailing(
    policies: Policies,
    keeps: (expression: string) => boolean,
  ): string[] {
    return policies
      .filter(({ using, withCheck }) => {
        const expressions = [using, withCheck].filter(
          (expression) => expression !== null,
        );
        return expressions.length === 0 || !expressions.every(keeps);
      })
      .map(({ name }) => name);
  }

  /** Whether the expression compares `workspace_id` with the `app.workspace_id` setting. */
  private namesWorkspace(expression: string): boolean {
    return (
      /(?<!app\.)\bworkspace_id\b/.test(expression) &&
      expression.includes('app.workspace_id')
    );
  }

  /**
   * Whether the expression reads from `parent` and uses the table's own `through` column, which
   * Postgres prints bare or behind the table's name. Behind any other name it is another column.
   */
  private reachesParent(
    expression: string,
    {
      table,
      through,
      parent,
    }: { table: string; through: string; parent: string },
  ): boolean {
    return (
      new RegExp(`\\bFROM ${parent}\\b`).test(expression) &&
      new RegExp(`(?:\\b${table}\\.|(?<![\\w.]))${through}\\b`).test(expression)
    );
  }
}

export const policyScopeRule: PolicyScopeRule = new ExpressionPolicyScopeRule();
