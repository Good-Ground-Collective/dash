import { describe, expect, it } from 'vitest';

import { EntityTag } from '#src/benches/services/entity-tag/entity-tag.ts';

describe('EntityTag matches', () => {
  const payload = { watchList: ['claude'], samplingIntervalSeconds: 30 };
  const tag = EntityTag.of(payload);

  it.each([
    ['the tag', tag],
    ['a weak form of the tag', `W/${tag}`],
    ['a list that holds it', `"other", ${tag}`],
    ['a star', '*'],
  ])('accepts %s', (_label, header) => {
    expect(EntityTag.matches({ header, tag })).toBe(true);
  });

  it.each([
    ['no header', undefined],
    ['another tag', '"other"'],
    ['an empty header', ''],
  ])('refuses %s', (_label, header) => {
    expect(EntityTag.matches({ header, tag })).toBe(false);
  });

  it('gives different configs different tags and equal ones one', () => {
    expect(EntityTag.of({ ...payload })).toBe(tag);
    expect(EntityTag.of({ ...payload, samplingIntervalSeconds: 31 })).not.toBe(
      tag,
    );
  });
});
