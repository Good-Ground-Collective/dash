import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GithubFeed } from '#lib/api/github-feed-contracts.ts';
import type { Viewer } from '#lib/api/mission-control.ts';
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
  comments: [],
  reviews: [],
  reviewers: [],
  requestedReviewers: [],
  closingIssues: [],
  truncated: false,
};

class Visit {
  static of(props: {
    viewer: Viewer | null;
    id: string;
    feed?: GithubFeed;
    down?: boolean;
    calls?: string[];
  }): PullViewPageEvent {
    return {
      params: { id: props.id },
      parent: async () => ({ viewer: props.viewer, recoveryCodes: null }),
      fetch: async (input) => {
        if (String(input).includes('/pulls/')) {
          props.calls?.push(String(input));
          return Response.json(details);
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

    expect(data).toEqual({ pull: { status: 'failed' }, live: null });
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
