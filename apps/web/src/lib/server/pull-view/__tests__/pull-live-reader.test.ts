import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MissionControlPullLiveReader,
  type PullLiveReader,
} from '#lib/server/pull-view/pull-live-reader.ts';

const details = {
  id: 'PR_1',
  connectionKind: 'guest',
  comments: [],
  reviews: [],
  reviewers: [],
  requestedReviewers: [],
  closingIssues: [],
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
