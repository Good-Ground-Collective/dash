import { describe, expect, it } from 'vitest';

import { CombinedProjectFields } from '#src/objectives/services/field-mapping-fields/combined-project-fields.ts';

describe('CombinedProjectFields', () => {
  it('joins fields of one name and kind, with every option in first-seen order', () => {
    const combined = CombinedProjectFields.of([
      [
        {
          id: 'PVTSSF_1',
          name: 'Priority',
          kind: 'choice',
          options: ['P1', 'P2'],
        },
      ],
      [
        {
          id: 'PVTSSF_2',
          name: 'Priority',
          kind: 'choice',
          options: ['P2', 'Urgent'],
        },
        { id: 'PVTF_2', name: 'Ship date', kind: 'date', options: [] },
      ],
    ]);

    expect(combined).toEqual([
      {
        id: 'Priority',
        name: 'Priority',
        kind: 'choice',
        options: ['P1', 'P2', 'Urgent'],
      },
      { id: 'Ship date', name: 'Ship date', kind: 'date', options: [] },
    ]);
  });

  it('lists a name once for each kind it has', () => {
    const combined = CombinedProjectFields.of([
      [{ id: 'PVTSSF_1', name: 'Due', kind: 'choice', options: ['Soon'] }],
      [{ id: 'PVTF_2', name: 'Due', kind: 'date', options: [] }],
    ]);

    expect(combined.map(({ name, kind }) => [name, kind])).toEqual([
      ['Due', 'choice'],
      ['Due', 'date'],
    ]);
  });
});
