import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { HttpPullDetails } from '#lib/api/pull-details/pull-details.ts';

const wire = {
  id: 'PR_1',
  connectionKind: 'owned',
  description: { body: '', bodyHtml: '' },
  comments: [
    {
      author: { login: 'ada', avatarUrl: null },
      body: 'Looks good\nto me',
      bodyHtml: '<p>Looks good<br>to me</p>',
      createdAt: '2026-11-27T08:00:00.000Z',
      url: 'https://github.com/acme/web/pull/1#issuecomment-1',
    },
  ],
  reviews: [
    {
      author: { login: 'grace', avatarUrl: 'https://example.test/g.png' },
      state: 'APPROVED',
      body: '',
      bodyHtml: '',
      submittedAt: null,
      commitSha: 'a1b2c3d',
      url: 'https://github.com/acme/web/pull/1#pullrequestreview-1',
    },
  ],
  reviewers: [{ login: 'grace', state: 'APPROVED', submittedAt: null }],
  requestedReviewers: [{ kind: 'team', name: 'acme/platform' }],
  closingIssues: [],
  ticketLinks: { links: [], hasRules: false },
  truncated: true,
};

class Calls {
  readonly seen: { url: string; init: RequestInit | undefined }[] = [];

  fetching(response: () => Response): typeof fetch {
    return async (input, init) => {
      this.seen.push({ url: String(input), init });
      return response();
    };
  }
}

const baseUrl = 'https://api.example.test';

describe('HttpPullDetails', () => {
  it('reads the details with credentials, the id encoded into the path', async () => {
    const calls = new Calls();
    const client = new HttpPullDetails({
      baseUrl,
      fetch: calls.fetching(() => Response.json(wire)),
    });

    const details = await client.get('acme/web/pull/1');

    expect(calls.seen[0]?.url).toBe(
      'https://api.example.test/integrations/github/pulls/acme%2Fweb%2Fpull%2F1',
    );
    expect(calls.seen[0]?.init?.credentials).toBe('include');
    expect(details.truncated).toBe(true);
    expect(details.comments[0]?.createdAt).toEqual(
      new Date('2026-11-27T08:00:00.000Z'),
    );
    expect(details.reviews[0]?.submittedAt).toBeNull();
    expect(details.requestedReviewers).toEqual([
      { kind: 'team', name: 'acme/platform' },
    ]);
  });

  it('rejects with Mission Control’s status, code and message', async () => {
    const client = new HttpPullDetails({
      baseUrl,
      fetch: new Calls().fetching(() =>
        Response.json(
          { code: 'PULL_REQUEST_RATE_LIMITED', message: 'Try again soon.' },
          { status: 429 },
        ),
      ),
    });

    await expect(client.get('PR_1')).rejects.toMatchObject({
      status: 429,
      code: 'PULL_REQUEST_RATE_LIMITED',
      message: 'Try again soon.',
    });
    await expect(client.get('PR_1')).rejects.toBeInstanceOf(
      MissionControlError,
    );
  });
});

describe('HttpPullDetails contract', () => {
  it('rejects a comment link that is not http(s)', async () => {
    const [comment] = wire.comments;
    const client = new HttpPullDetails({
      baseUrl,
      fetch: new Calls().fetching(() =>
        Response.json({
          ...wire,
          comments: [{ ...comment, url: 'javascript:alert(1)' }],
        }),
      ),
    });

    await expect(client.get('PR_1')).rejects.toMatchObject({
      name: 'ZodError',
      issues: [expect.objectContaining({ path: ['comments', 0, 'url'] })],
    });
  });

  it('rejects an answer that does not match the contract', async () => {
    const client = new HttpPullDetails({
      baseUrl,
      fetch: new Calls().fetching(() => Response.json({ id: 'PR_1' })),
    });

    await expect(client.get('PR_1')).rejects.toBeInstanceOf(z.ZodError);
  });
});
