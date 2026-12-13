import { describe, expect, it } from 'vitest';
import { CollapsedInitiatives } from '#lib/objectives/collapse/collapsed-initiatives.ts';
import { CollapsedInitiativesCookie } from '#lib/objectives/collapse/collapsed-initiatives-cookie.ts';

describe('CollapsedInitiativesCookie', () => {
  const cookie = new CollapsedInitiativesCookie({ viewerId: 'u1' });

  it('reads back what it serialized', () => {
    const value = cookie.serialize(
      new CollapsedInitiatives({ collapsed: ['a', 'b'] }),
    );

    expect(cookie.parse(value ?? undefined).ids).toEqual(['a', 'b']);
  });

  it('reads everything expanded when there is no cookie', () => {
    expect(cookie.parse(undefined).ids).toEqual([]);
  });

  it('reads everything expanded for malformed, mistyped or another viewer’s values', () => {
    for (const raw of [
      '{nope',
      'null',
      '{"viewer":"u1","ids":[1]}',
      '{"viewer":"u1","ids":"a"}',
      '{"viewer":"u2","ids":["a"]}',
    ]) {
      expect(cookie.parse(raw).ids, raw).toEqual([]);
    }
  });

  it('reads everything expanded when the value or its list is oversized', () => {
    const many = JSON.stringify({
      viewer: 'u1',
      ids: Array.from({ length: 101 }, (_, i) => `i${i}`),
    });

    expect(cookie.parse(many).ids).toEqual([]);
    expect(cookie.parse('x'.repeat(5000)).ids).toEqual([]);
  });

  it('does not serialize a set too big for a cookie', () => {
    const ids = Array.from({ length: 101 }, (_, i) => `i${i}`);

    expect(cookie.serialize(new CollapsedInitiatives({ collapsed: ids }))).toBe(
      null,
    );
  });
});
