import { expect, it } from 'vitest';

import { ScopedSchema } from '#src/workspaces/__tests__/support/scope-check/scoped-schema.ts';

/** Which of a policy's two expressions have to name the workspace. */
export class PolicyExpressionCases {
  static define(): void {
    it('accepts an INSERT policy that only checks new rows against the workspace', () => {
      const insert = ScopedSchema.policy('connection', {
        name: 'insert',
        command: 'INSERT',
        using: null,
        withCheck: ScopedSchema.WORKSPACE_EXPRESSION,
      });
      const { MIGRATED: migrated, SCOPES: scoped } = ScopedSchema;
      const policies = [...migrated.policies, insert];

      expect(ScopedSchema.problems(scoped, { ...migrated, policies })).toEqual(
        [],
      );
    });

    it('reports a policy with no expression at all', () => {
      const empty = ScopedSchema.policy('connection', {
        name: 'empty',
        using: null,
      });
      const { MIGRATED: migrated, SCOPES: scoped } = ScopedSchema;
      const policies = [...migrated.policies, empty];

      expect(ScopedSchema.problems(scoped, { ...migrated, policies })).toEqual([
        'connection: its policy empty must reference workspace_id and app.workspace_id',
      ]);
    });
  }
}
