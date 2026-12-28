import { expect, it } from 'vitest';

import { ScopedSchema } from '#src/workspaces/__tests__/support/scope-check/scoped-schema.ts';
import type { DatabaseSchema } from '#src/workspaces/services/table-scope-check/database-schema.ts';

const throughRepository = ScopedSchema.inheritedExpression(
  'release',
  'repository_id',
  'repository',
);

/** What a policy of an `inherits` table has to reference. */
export class InheritedPolicyCases {
  static define(): void {
    it.each([
      ['ignores the parent', { using: '(repository_id IS NOT NULL)' }],
      [
        'ignores the through column',
        { using: '(EXISTS ( SELECT 1 FROM repository p))' },
      ],
      [
        'reads the parent’s column of the same name',
        {
          using:
            '(EXISTS ( SELECT 1 FROM repository p WHERE (p.repository_id = p.id)))',
        },
      ],
      [
        'reads another table',
        {
          using:
            '(EXISTS ( SELECT 1 FROM repository_note p WHERE (p.id = release.repository_id)))',
        },
      ],
      ['lets any new row in', { withCheck: 'true' }],
      ['has no expression at all', { using: null }],
    ])('reports an inherited policy that %s', (_, change) => {
      expect(InheritedPolicyCases.problems(change)).toEqual([
        'release: its policy open must reference repository_id and repository',
      ]);
    });

    it.each([
      ['qualifies the column with its table', { using: throughRepository }],
      [
        'leaves the column bare',
        { using: '(repository_id IN ( SELECT p.id FROM repository p))' },
      ],
    ])('accepts an inherited policy that %s', (_, change) => {
      expect(InheritedPolicyCases.problems(change)).toEqual([]);
    });
  }

  /** The problems of `MIGRATED` with a second policy on `release`, changed as a case says. */
  private static problems(
    change: Partial<DatabaseSchema['policies'][number]>,
  ): string[] {
    const { MIGRATED: migrated, SCOPES: scoped } = ScopedSchema;
    const open = ScopedSchema.policy('release', { name: 'open', ...change });
    return ScopedSchema.problems(scoped, {
      ...migrated,
      policies: [...migrated.policies, open],
    });
  }
}
