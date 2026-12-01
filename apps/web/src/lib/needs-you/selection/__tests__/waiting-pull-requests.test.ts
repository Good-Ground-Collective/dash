import { describe, expect, it } from 'vitest';
import { SampleFeed } from '#lib/github-feed/__tests__/support/sample-feed.ts';
import type { GithubFeedState } from '#lib/github-feed/feed-view.ts';
import { WaitingPullRequests } from '#lib/needs-you/selection/waiting-pull-requests.ts';

const now = new Date('2026-11-27T12:00:00Z');

class Clock {
  static hoursAgo(hours: number): Date {
    return new Date(now.getTime() - hours * 60 * 60 * 1000);
  }
}

const failing = {
  state: 'failure',
  success: 3,
  failure: 2,
  pending: 0,
} as const;
const passing = {
  state: 'success',
  success: 5,
  failure: 0,
  pending: 0,
} as const;

const loaded: GithubFeedState = {
  status: 'loaded',
  feed: SampleFeed.feed({
    connections: [SampleFeed.connection()],
    reviewRequests: [
      SampleFeed.pull({ id: 'review-old', updatedAt: Clock.hoursAgo(30) }),
      SampleFeed.pull({ id: 'review-new', updatedAt: Clock.hoursAgo(1) }),
    ],
    myPullRequests: [
      SampleFeed.myPull({
        id: 'mine-red',
        checks: failing,
        updatedAt: Clock.hoursAgo(2),
      }),
      SampleFeed.myPull({ id: 'mine-green', checks: passing }),
      SampleFeed.myPull({ id: 'mine-no-checks' }),
      SampleFeed.myPull({ id: 'mine-closed', state: 'closed' }),
    ],
  }),
};

describe('WaitingPullRequests', () => {
  it('lists open review requests and the viewer’s open pull requests with failing checks, newest first', () => {
    expect(WaitingPullRequests.of(loaded).map((row) => row.id)).toEqual([
      'review-new',
      'mine-red',
      'review-old',
    ]);
  });

  it('labels each row with why it needs the viewer', () => {
    const [review, red] = WaitingPullRequests.of(loaded);

    expect(review?.badges).toEqual([{ label: 'Review', tone: 'warn' }]);
    expect(red?.badges).toEqual([
      {
        label: '2 checks failing',
        tone: 'bad',
        action: expect.objectContaining({ repoPanel: null }),
      },
    ]);
    expect(red?.href).toBe('https://github.com/acme-labs/api/pull/42');
  });

  it('keeps the Draft badge on a draft review request', () => {
    const state: GithubFeedState = {
      status: 'loaded',
      feed: SampleFeed.feed({
        connections: [SampleFeed.connection()],
        reviewRequests: [SampleFeed.pull({ id: 'draft', draft: true })],
      }),
    };

    expect(WaitingPullRequests.of(state)[0]?.badges).toEqual([
      { label: 'Review', tone: 'warn' },
      { label: 'Draft', tone: 'neutral' },
    ]);
  });

  it('is empty when nothing waits, when the feed failed and when there is none', () => {
    const quiet: GithubFeedState = {
      status: 'loaded',
      feed: SampleFeed.feed({ connections: [SampleFeed.connection()] }),
    };

    expect(WaitingPullRequests.of(quiet)).toEqual([]);
    expect(WaitingPullRequests.of({ status: 'failed' })).toEqual([]);
    expect(WaitingPullRequests.of(null)).toEqual([]);
  });
});

describe('WaitingPullRequests after a merge or close', () => {
  it('drops a pull request that merged or closed, even when its last checks failed or a stale read calls it open', () => {
    const state: GithubFeedState = {
      status: 'loaded',
      feed: SampleFeed.feed({
        connections: [SampleFeed.connection()],
        reviewRequests: [
          SampleFeed.pull({ id: 'review-closed', state: 'closed' }),
        ],
        myPullRequests: [
          SampleFeed.myPull({
            id: 'mine-merged',
            state: 'merged',
            checks: failing,
          }),
          SampleFeed.myPull({
            id: 'mine-closed-red',
            state: 'closed',
            checks: failing,
          }),
          SampleFeed.myPull({ id: 'mine-stale-open', checks: failing }),
        ],
        recentMerges: [
          SampleFeed.pull({
            id: 'mine-stale-open',
            state: 'merged',
            mergedAt: Clock.hoursAgo(1),
          }),
        ],
      }),
    };

    expect(WaitingPullRequests.of(state)).toEqual([]);
  });
});
