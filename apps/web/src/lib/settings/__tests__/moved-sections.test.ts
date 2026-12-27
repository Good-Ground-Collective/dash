import {
  isRedirect,
  type RequestEvent,
  type RequestHandler,
} from '@sveltejs/kit';
import { describe, expect, it } from 'vitest';
import {
  MovedSections,
  movedSections,
  type MovedSectionPath,
} from '#lib/settings/moved-sections.ts';

class Moves {
  /** The redirect the retired URL's handler throws. */
  static redirectOf(from: MovedSectionPath) {
    // SAFETY: the handler ignores its event, so an empty one is all it needs.
    return Moves.thrownBy(MovedSections.handler(from), {} as RequestEvent);
  }

  static thrownBy(handler: RequestHandler, event: RequestEvent) {
    try {
      void handler(event);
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
    ['/settings/github', '/settings/integrations/github'],
    ['/settings/jira', '/settings/integrations/jira'],
    ['/settings/status-mapping', '/settings/integrations/github'],
  ] as const)('redirects %s to %s', (from, to) => {
    const thrown = Moves.redirectOf(from);

    expect(thrown.status).toBe(308);
    expect(thrown.location).toBe(to);
  });

  it.each([
    ['', '/settings/integrations/github'],
    [
      '?connect=error&provider=github&reason=denied',
      '/settings/integrations/github?connect=error&provider=github&reason=denied',
    ],
  ])('carries the query %j over to %s', (query, to) => {
    const url = new URL(`http://dash.test/settings/github${query}`);
    // SAFETY: the handler reads only the event's URL.
    const event = { url } as RequestEvent;

    const thrown = Moves.thrownBy(
      MovedSections.handlerKeepingQuery('/settings/github'),
      event,
    );

    expect(thrown.status).toBe(308);
    expect(thrown.location).toBe(to);
  });

  it('covers every retired URL', () => {
    expect(Object.keys(movedSections).sort()).toEqual([
      '/settings/appearance',
      '/settings/github',
      '/settings/jira',
      '/settings/notifications',
      '/settings/passkeys',
      '/settings/recovery-codes',
      '/settings/status-mapping',
    ]);
  });
});
