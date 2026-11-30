import { describe, expect, it } from 'vitest';

import { BriefingText } from '#src/briefing/services/briefing-text/briefing-text.ts';

describe('BriefingText cap', () => {
  const limit = 10;

  it('keeps text that already fits', () => {
    expect(BriefingText.cap('a'.repeat(limit), limit)).toBe('a'.repeat(limit));
  });

  it('cuts long text to the limit with an ellipsis', () => {
    const result = BriefingText.cap('a'.repeat(50), limit);

    expect(result).toBe(`${'a'.repeat(limit - 1)}…`);
    expect(result).toHaveLength(limit);
  });

  it('cuts before a surrogate pair that straddles the cut point', () => {
    const result = BriefingText.cap(`${'a'.repeat(limit - 2)}😀bcd`, limit);

    expect(result.isWellFormed()).toBe(true);
    expect(result.length).toBeLessThanOrEqual(limit);
    expect(result).toBe(`${'a'.repeat(limit - 2)}…`);
  });

  it('keeps a surrogate pair that ends exactly at the cut point', () => {
    const result = BriefingText.cap(`${'a'.repeat(limit - 3)}😀bcd`, limit);

    expect(result.isWellFormed()).toBe(true);
    expect(result).toBe(`${'a'.repeat(limit - 3)}😀…`);
  });
});
