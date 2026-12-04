import { describe, expect, it } from 'vitest';
import { UsdFormat } from '#lib/currency/usd-format.ts';

describe('UsdFormat', () => {
  it('words an amount spent in cents, and a fraction of a cent as under a cent', () => {
    expect(UsdFormat.spent(2.5)).toBe('$2.50');
    expect(UsdFormat.spent(0)).toBe('$0.00');
    expect(UsdFormat.spent(0.004)).toBe('under $0.01');
  });

  it('words a cap without cents when it is whole', () => {
    expect(UsdFormat.cap(10)).toBe('$10');
    expect(UsdFormat.cap(2.25)).toBe('$2.25');
  });
});
