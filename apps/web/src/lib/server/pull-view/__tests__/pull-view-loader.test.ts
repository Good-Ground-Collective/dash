import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GithubFeed } from '#lib/api/github-feed-contracts.ts';
import type { Viewer } from '#lib/api/mission-control.ts';
import type { PullDetails } from '#lib/api/pull-details/pull-details-contracts.ts';
import { SampleFeed } from '#lib/github-feed/__tests__/support/sample-feed.ts';
import type { PullViewPageEvent } from '#lib/server/pull-view/pull-view-loader.ts';
import { MissionControlPullViewLoader } from '#lib/server/pull-view/pull-view-loader.ts';

const ada: Viewer = {
  id: 'u1',
  name: 'Ada Lovelace',
  email: 'ada@example.com',
  theme: 'characters',
  colorMode: null,
  timeZone: 'America/New_York',
};

const details = {
  id: 'PR_1',
  connectionKind: 'owned',
  description: { body: '', bodyHtml: '' },
  comments: [],
  reviews: [],
  reviewers: [],
  requestedReviewers: [],
  closingIssues: [],
  ticketLinks: { links: [], hasRules: false },
  truncated: false,
};

const allowed = { allowed: true, reason: null };
const reviewState = {
  pullRequestId: 'PR_1',
  connectionKind: 'owned',
  postsAs: 'ada-example',
  headSha: 'abc123',
  actions: { approve: allowed, requestChanges: allowed, comment: allowed },
};

const picksReport = {
  configured: true,
  budget: { reached: false, resetsAt: '2027-01-01T12:00:00.000Z' },
  stoppedBecause: null,
  headSha: 'abc123',
  picks: null,
};

class Visit {
  static of(props: {
    viewer: Viewer | null;
    id: string;
    feed?: GithubFeed;
    down?: boolean;
    calls?: string[];
    closing?: PullDetails['closingIssues'];
    objectives?: 'down';
    requested?: string[];
    review?: 'down';
  }): PullViewPageEvent {
    return {
      params: { id: props.id },
      url: new URL(`https://dash.example.test/github/pulls/${props.id}`),
      parent: async () => ({ viewer: props.viewer, recoveryCodes: null }),
      fetch: async (input) => {
        if (String(input).includes('/review-picks/')) {
          return Response.json(picksReport);
        }
        if (String(input).endsWith('/review-state')) {
          props.requested?.push(String(input));
          if (props.review === 'down') {
            return new Response('nope', { status: 502 });
          }
          return Response.json(reviewState);
        }
        if (String(input).includes('/pulls/')) {
          props.calls?.push(String(input));
          return Response.json({
            ...details,
            closingIssues: props.closing ?? [],
          });
        }
        props.requested?.push(String(input));
        if (String(input).includes('/objectives')) {
          if (props.objectives === 'down') {
            return new Response('nope', { status: 502 });
          }
          return Response.json({ connections: [], initiatives: [] });
        }
        if (props.down === true) return new Response('nope', { status: 502 });
        return Response.json(props.feed ?? SampleFeed.feed());
      },
    };
  }
}

const loader = new MissionControlPullViewLoader({
  apiBaseUrl: 'https://api.example.test',
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('MissionControlPullViewLoader', () => {
  it('sends a signed-out visitor to sign in', async () => {
    await expect(
      loader.pull(Visit.of({ viewer: null, id: 'PR_1' })),
    ).rejects.toMatchObject({ status: 303, location: '/sign-in' });
  });

  it('answers 404 for an id that is in none of the person’s lists', async () => {
    const feed = SampleFeed.feed({
      reviewRequests: [SampleFeed.asked({ id: 'PR_1' })],
    });

    await expect(
      loader.pull(Visit.of({ viewer: ada, id: 'PR_9', feed })),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('answers a failed state, not an error, when the feed can not be read', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const data = await loader.pull(
      Visit.of({ viewer: ada, id: 'PR_1', down: true }),
    );

    expect(data).toEqual({
      pull: { status: 'failed' },
      live: null,
      linkedTickets: [],
      review: null,
      picks: null,
    });
  });

  it('finds a review request', async () => {
    const feed = SampleFeed.feed({
      reviewRequests: [SampleFeed.asked({ id: 'PR_1', title: 'Review me' })],
    });

    const { pull } = await loader.pull(
      Visit.of({ viewer: ada, id: 'PR_1', feed }),
    );

    expect(pull.status === 'loaded' && pull.found).toMatchObject({
      source: 'review',
      pull: { title: 'Review me' },
    });
  });

  it('finds a recent merge', async () => {
    const feed = SampleFeed.feed({
      recentMerges: [SampleFeed.pull({ id: 'PR_2', state: 'merged' })],
    });

    const { pull } = await loader.pull(
      Visit.of({ viewer: ada, id: 'PR_2', feed }),
    );

    expect(pull.status === 'loaded' && pull.found.source).toBe('merged');
  });

  it('prefers the person’s own copy, which names the failing checks', async () => {
    const feed = SampleFeed.feed({
      reviewRequests: [SampleFeed.asked({ id: 'PR_1' })],
      myPullRequests: [SampleFeed.myPull({ id: 'PR_1' })],
    });

    const { pull } = await loader.pull(
      Visit.of({ viewer: ada, id: 'PR_1', feed }),
    );

    expect(pull.status === 'loaded' && pull.found.source).toBe('mine');
  });
});

describe('MissionControlPullViewLoader live details', () => {
  it('carries the picked lines read for the pull request, and none when the feed failed', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const feed = SampleFeed.feed({
      reviewRequests: [SampleFeed.asked({ id: 'PR_1' })],
    });

    const loaded = await loader.pull(
      Visit.of({ viewer: ada, id: 'PR_1', feed }),
    );
    const failed = await loader.pull(
      Visit.of({ viewer: ada, id: 'PR_1', down: true }),
    );

    expect(loaded.picks).toMatchObject({ status: 'loaded' });
    expect(failed.picks).toBeNull();
  });

  it('reads the live details of a pull request that is in the feed', async () => {
    const feed = SampleFeed.feed({
      reviewRequests: [SampleFeed.asked({ id: 'PR_1' })],
    });

    const data = await loader.pull(Visit.of({ viewer: ada, id: 'PR_1', feed }));

    expect(data.live).toMatchObject({ status: 'loaded' });
  });

  it('reads live details alongside the feed, and still answers 404 for a pull request that is not in the feed', async () => {
    const calls: string[] = [];

    await expect(
      loader.pull(Visit.of({ viewer: ada, id: 'PR_9', calls })),
    ).rejects.toMatchObject({ status: 404 });
    expect(calls).toHaveLength(1);
  });
});

describe('MissionControlPullViewLoader review state', () => {
  const feed = SampleFeed.feed({
    reviewRequests: [SampleFeed.asked({ id: 'PR_1' })],
  });

  it('returns what Mission Control says about reviewing', async () => {
    const data = await loader.pull(Visit.of({ viewer: ada, id: 'PR_1', feed }));

    expect(data.review).toEqual(reviewState);
  });

  it('returns null, and still loads the page, when the read fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const data = await loader.pull(
      Visit.of({ viewer: ada, id: 'PR_1', feed, review: 'down' }),
    );

    expect(data.review).toBeNull();
    expect(data.pull.status).toBe('loaded');
  });

  it('does not read it when the feed failed', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const requested: string[] = [];

    await loader.pull(
      Visit.of({ viewer: ada, id: 'PR_1', down: true, requested }),
    );

    expect(requested.some((url) => url.endsWith('/review-state'))).toBe(false);
  });
});

describe('MissionControlPullViewLoader objectives', () => {
  const feed = SampleFeed.feed({
    reviewRequests: [SampleFeed.asked({ id: 'PR_1' })],
  });
  const closing = [
    {
      repository: 'acme-labs/api',
      number: 12,
      title: 'Add rate limits',
      url: 'https://github.com/acme-labs/api/issues/12',
    },
  ];

  it('does not read the objectives for a pull request that closes nothing', async () => {
    const requested: string[] = [];

    const data = await loader.pull(
      Visit.of({ viewer: ada, id: 'PR_1', feed, requested }),
    );

    expect(data.linkedTickets).toEqual([]);
    expect(requested.some((url) => url.includes('/objectives'))).toBe(false);
  });

  it('reads every objective, whatever its status, when the pull request closes an issue', async () => {
    const requested: string[] = [];

    const data = await loader.pull(
      Visit.of({ viewer: ada, id: 'PR_1', feed, closing, requested }),
    );

    expect(data.linkedTickets).toMatchObject([
      { reference: 'acme-labs/api #12', placements: [] },
    ]);
    expect(Object.keys(data).sort()).toEqual([
      'linkedTickets',
      'live',
      'picks',
      'pull',
      'review',
    ]);
    expect(JSON.stringify(data)).not.toMatch(/"(initiatives|epics)"/u);
    expect(requested.filter((url) => url.includes('/objectives'))).toHaveLength(
      1,
    );
    expect(requested.join(' ')).toContain('parked');
  });

  it('answers a failed objectives read, not an error', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const data = await loader.pull(
      Visit.of({ viewer: ada, id: 'PR_1', feed, closing, objectives: 'down' }),
    );

    expect(data.linkedTickets).toMatchObject([
      { title: 'Add rate limits', placements: [] },
    ]);
  });
});

describe('MissionControlPullViewLoader objectives after a failed live read', () => {
  it('reads the objectives for an issue only the stored feed names, when the live read failed', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const merged = SampleFeed.feed({
      recentMerges: [
        SampleFeed.pull({
          id: 'PR_2',
          state: 'merged',
          closingIssues: [{ repository: 'acme-labs/api', number: 12 }],
        }),
      ],
    });
    const event = Visit.of({ viewer: ada, id: 'PR_2', feed: merged });

    const data = await loader.pull({
      ...event,
      fetch: async (input, init) =>
        String(input).includes('/pulls/')
          ? new Response('nope', { status: 502 })
          : event.fetch(input, init),
    });

    expect(data.live).toMatchObject({ status: 'failed' });
    expect(data.linkedTickets).toMatchObject([
      { reference: 'acme-labs/api #12', title: null },
    ]);
  });
});
