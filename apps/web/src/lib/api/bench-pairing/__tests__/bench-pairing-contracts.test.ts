import { describe, expect, it } from 'vitest';
import {
  benchIdSchema,
  typedPairingCodeSchema,
} from '#lib/api/bench-pairing/bench-pairing-contracts.ts';

describe('typedPairingCodeSchema', () => {
  it.each(['KXQF-7HPM', 'kxqf7hpm', ' kxqf 7hpm '])(
    'reads %s as the code the bench shows',
    (typed) => {
      expect(typedPairingCodeSchema.parse(typed)).toBe('KXQF7HPM');
    },
  );

  it.each(['KXQF', 'KXQF-7HP0', 'KXQF-7HPMM'])(
    'refuses %s, which the bench can’t have shown',
    (typed) => {
      expect(typedPairingCodeSchema.safeParse(typed).success).toBe(false);
    },
  );
});

describe('benchIdSchema', () => {
  it.each(['mac-studio', 'v1.2', '.hidden', 'a_b'])('accepts %s', (id) => {
    expect(benchIdSchema.parse(id)).toBe(id);
  });

  it.each(['', 'mac studio', '..', 'mac/studio'])('refuses %s', (id) => {
    expect(benchIdSchema.safeParse(id).success).toBe(false);
  });

  it('trims the typed id', () => {
    expect(benchIdSchema.parse('  mac-studio ')).toBe('mac-studio');
  });
});
