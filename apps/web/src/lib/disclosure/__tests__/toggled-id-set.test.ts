import { describe, expect, it } from 'vitest';
import { ToggledIdSet } from '#lib/disclosure/toggled-id-set.ts';

describe('ToggledIdSet', () => {
  it('starts empty', () => {
    const set = new ToggledIdSet();

    expect(set.ids).toEqual([]);
    expect(set.has('a')).toBe(false);
  });

  it('knows which ids it holds', () => {
    const set = new ToggledIdSet({ ids: ['a'] });

    expect(set.has('a')).toBe(true);
    expect(set.has('b')).toBe(false);
  });

  it('adds an id that is absent and removes one that is present', () => {
    const added = new ToggledIdSet().toggled('a');

    expect(added.has('a')).toBe(true);
    expect(added.toggled('a').has('a')).toBe(false);
  });

  it('keeps the other ids when one is flipped', () => {
    const next = new ToggledIdSet({ ids: ['b'] }).toggled('a');

    expect(next.ids.toSorted()).toEqual(['a', 'b']);
  });

  it('leaves the original untouched', () => {
    const original = new ToggledIdSet({ ids: ['b'] });
    original.toggled('a');
    original.toggled('b');

    expect(original.ids).toEqual(['b']);
  });
});
