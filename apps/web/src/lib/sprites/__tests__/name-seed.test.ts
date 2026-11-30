import { describe, expect, it } from 'vitest';
import { NameSeed } from '#lib/sprites/name-seed.ts';

describe('NameSeed', () => {
  it('gives the same name the same seed and different names different seeds', () => {
    expect(NameSeed.of('rook')).toBe(NameSeed.of('rook'));
    expect(NameSeed.of('rook')).not.toBe(NameSeed.of('juno'));
  });
});
