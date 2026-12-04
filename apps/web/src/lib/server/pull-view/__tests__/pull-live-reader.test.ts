import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MissionControlPullLiveReader,
  type PullLiveReader,
} from '#lib/server/pull-view/pull-live-reader.ts';

const details = {
  id: 'PR_1',
  connectionKind: 'guest',
  description: { body: '', bodyHtml: '' },
  comments: [],
  reviews: [],
  reviewers: [],
  requestedReviewers: [],
  closingIssues: [],
  ticketLinks: { links: [], hasRules: false },
  truncated: false,
};

const reader: PullLiveReader = new MissionControlPullLiveReader({
  apiBaseUrl: 'https://api.example.test',
});

const generic =
  'GitHub’s conversation for this pull request could not be loaded.';

class Answer {
  static fetching(response: () => Response | Promise<Response>): typeof fetch {
    return async () => response();
  }
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('MissionControlPullLiveReader', () => {
  it('loads the details, for a guest connection as for an owned one', async () => {
    const state = await reader.read({
      fetch: Answer.fetching(() => Response.json(details)),
      id: 'PR_1',
    });

    expect(state).toMatchObject({
      status: 'loaded',
      details: { id: 'PR_1', connectionKind: 'guest' },
    });
  });

  it.each([429, 403, 404, 503])(
    'turns a refusal with status %i into the server’s message',
    async (status) => {
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);

      const state = await reader.read({
        fetch: Answer.fetching(() =>
          Response.json(
            { code: 'PULL_REQUEST_UNAVAILABLE', message: 'GitHub said no.' },
            { status },
          ),
        ),
        id: 'PR_1',
      });

      expect(state).toEqual({ status: 'failed', message: 'GitHub said no.' });
    },
  );

  it('words a failure that is not a refusal, such as a timeout', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const state = await reader.read({
      fetch: Answer.fetching(() => Promise.reject(new Error('timed out'))),
      id: 'PR_1',
    });

    expect(state).toEqual({ status: 'failed', message: generic });
  });

  it('does not show a gateway’s page as the message', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const state = await reader.read({
      fetch: Answer.fetching(
        () => new Response('<html>bad gateway</html>', { status: 502 }),
      ),
      id: 'PR_1',
    });

    expect(state).toEqual({ status: 'failed', message: generic });
  });

  it('does not show the wording of a refusal that is not about the pull request', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const state = await reader.read({
      fetch: Answer.fetching(() =>
        Response.json({ code: 'SIGN_IN_REQUIRED' }, { status: 401 }),
      ),
      id: 'PR_1',
    });

    expect(state).toEqual({ status: 'failed', message: generic });
  });
});

describe('MissionControlPullLiveReader bodies', () => {
  it('strips scripts and event handlers from the description and every comment and review body', async () => {
    const hostile =
      '<p>Safe words</p><script>alert(1)</script><img src="x" onerror="alert(2)">';

    const state = await reader.read({
      fetch: Answer.fetching(() =>
        Response.json({
          ...details,
          description: { body: '', bodyHtml: hostile },
          comments: [
            {
              author: { login: 'ada', avatarUrl: null },
              body: '',
              bodyHtml: hostile,
              createdAt: '2026-11-27T10:00:00Z',
              url: 'https://example.test/acme-labs/api/pull/42#c-ada',
            },
          ],
          reviews: [
            {
              author: { login: 'grace', avatarUrl: null },
              state: 'COMMENTED',
              body: '',
              bodyHtml: hostile,
              submittedAt: '2026-11-27T09:00:00Z',
              url: 'https://example.test/acme-labs/api/pull/42#r-grace',
            },
          ],
        }),
      ),
      id: 'PR_1',
    });

    if (state.status !== 'loaded') {
      throw new Error('expected a loaded state');
    }
    const bodies = [
      state.details.description.bodyHtml,
      state.details.comments[0]?.bodyHtml ?? '',
      state.details.reviews[0]?.bodyHtml ?? '',
    ];

    expect(bodies).toHaveLength(3);
    for (const body of bodies) {
      expect(body).not.toContain('<script');
      expect(body).not.toContain('onerror');
      expect(body).toContain('<p>Safe words</p>');
    }
  });
});
