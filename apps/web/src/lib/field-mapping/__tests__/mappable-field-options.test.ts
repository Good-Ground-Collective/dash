import { describe, expect, it } from 'vitest';
import { MappableFieldOptions } from '#lib/field-mapping/mappable-field-options.ts';

const fields = [
  { id: 'Severity', name: 'Severity', kind: 'choice' as const, options: [] },
  { id: 'Ship by', name: 'Ship by', kind: 'date' as const, options: [] },
];

describe('MappableFieldOptions', () => {
  it('offers only the fields of the kind asked for', () => {
    expect(
      MappableFieldOptions.of({ fields, kind: 'date', chosen: null }),
    ).toEqual([{ id: 'Ship by', name: 'Ship by' }]);
  });

  it('keeps offering a chosen field the list no longer holds', () => {
    const chosen = { id: 'Urgency', name: 'Urgency' };

    expect(MappableFieldOptions.of({ fields, kind: 'choice', chosen })).toEqual(
      [chosen, { id: 'Severity', name: 'Severity' }],
    );
  });
});
