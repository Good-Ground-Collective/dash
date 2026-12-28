import { expect, it } from 'vitest';

import { SharedKeySchema } from '#src/workspaces/__tests__/support/scope-check/shared-key-schema.ts';

/** When sharing the key a parent is keyed on may stand for a foreign key to that parent. */
export class SharedKeyCases {
  static define(): void {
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
  }
}
