import { describe, expect, it } from 'vitest';

import { RepeatedValues } from '#src/checks/repeated-values.js';

describe('RepeatedValues', () => {
  it('finds nothing in an empty list', () => {
    expect(RepeatedValues.in([])).toEqual([]);
  });

  it('finds nothing when no value repeats', () => {
    expect(RepeatedValues.in(['a', 'b', 'c'])).toEqual([]);
  });

  it('reports a value given twice at the second entry', () => {
    expect(RepeatedValues.in(['a', 'b', 'a'])).toEqual([
      { index: 2, first: 0 },
    ]);
  });

  it('reports a value given three times once', () => {
    expect(RepeatedValues.in(['a', 'a', 'a'])).toEqual([
      { index: 1, first: 0 },
    ]);
  });

  it('reports each of two repeated values once', () => {
    expect(RepeatedValues.in(['a', 'b', 'a', 'b', 'a'])).toEqual([
      { index: 2, first: 0 },
      { index: 3, first: 1 },
    ]);
  });
});
