import { isRedirect, type RequestEvent } from '@sveltejs/kit';
import { describe, expect, it } from 'vitest';
import {
  MovedSections,
  movedSections,
  type MovedSectionPath,
} from '#lib/settings/moved-sections.ts';

class Moves {
  /** The redirect the retired URL's handler throws. */
  static redirectOf(from: MovedSectionPath) {
    try {
      // SAFETY: the handler ignores its event, so an empty one is all it needs.
      MovedSections.handler(from)({} as RequestEvent);
    } catch (thrown) {
      if (isRedirect(thrown)) return thrown;
      throw thrown;
    }
    throw new Error('expected a redirect');
  }
}

describe('MovedSections', () => {
  it.each([
    ['/settings/appearance', '/settings/profile#appearance'],
    ['/settings/notifications', '/settings/profile#notifications'],
    ['/settings/passkeys', '/settings/security#passkeys'],
    ['/settings/recovery-codes', '/settings/security#recovery-codes'],
  ] as const)('redirects %s to %s', (from, to) => {
    const thrown = Moves.redirectOf(from);

    expect(thrown.status).toBe(308);
    expect(thrown.location).toBe(to);
  });

  it('covers every retired URL', () => {
    expect(Object.keys(movedSections).sort()).toEqual([
      '/settings/appearance',
      '/settings/notifications',
      '/settings/passkeys',
      '/settings/recovery-codes',
    ]);
  });
});
