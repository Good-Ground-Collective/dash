import { describe, expect, it } from 'vitest';
import { E2eGroups } from '#support/projects/e2e-groups.ts';

describe('E2eGroups', () => {
  const named = (count: number): string[] =>
    Array.from({ length: count }, (_, index) => `project-${index}`);

  it.each([1, 30, 31, 128, 151])(
    'puts each of %i projects in one group, in order, within the bound',
    (count) => {
      const groups = E2eGroups.of(named(count));

      expect(groups.flat()).toEqual(named(count));
      for (const group of groups) {
        expect(group.length).toBeGreaterThan(0);
        expect(group.length).toBeLessThanOrEqual(30);
      }
    },
  );

  it('makes a new group, of near-equal size, when projects outgrow the bound', () => {
    expect(E2eGroups.of(named(60)).map((group) => group.length)).toEqual([
      30, 30,
    ]);
    expect(E2eGroups.of(named(61)).map((group) => group.length)).toEqual([
      20, 20, 21,
    ]);
  });
});
