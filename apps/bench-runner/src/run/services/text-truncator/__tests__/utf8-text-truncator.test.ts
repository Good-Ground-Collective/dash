import { describe, expect, it } from 'vitest';

import { Utf8TextTruncator } from '#src/run/services/text-truncator/utf8-text-truncator.ts';

describe('Utf8TextTruncator', () => {
  const truncator = new Utf8TextTruncator();

  it('cuts on a character boundary', () => {
    expect(truncator.truncate('abcdéf', 5)).toBe('abcd');
  });

  it('keeps text that fits', () => {
    expect(truncator.truncate('abcdé', 6)).toBe('abcdé');
  });
});
