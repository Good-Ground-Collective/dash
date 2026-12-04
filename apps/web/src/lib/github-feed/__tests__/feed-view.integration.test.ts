import { describe, expect, it } from 'vitest';
import { GithubFeedView } from '#lib/github-feed/feed-view.ts';
import { SampleFeed } from '#lib/github-feed/__tests__/support/sample-feed.ts';
import {
  ReviewQueueLayout,
  type SnoozeOverride,
} from '#lib/review-queue/review-queue-layout.ts';

describe('GithubFeedView requests from bots', () => {
  it('leaves requests from bots out of the review tab count and its groups', () => {
    const botFeed = SampleFeed.feed({
      reviewRequests: [
        SampleFeed.asked({ id: 'person' }),
        SampleFeed.asked({ id: 'bump', author: 'bumpbot', authorIsBot: true }),
        SampleFeed.asked({ id: 'patch', author: 'patchbot[bot]' }),
      ],
    });
    const view = new GithubFeedView({ feed: botFeed });

    expect(view.tabs[0]?.count).toBe(1);
    expect(
      view.groups.flatMap((group) => group.rows.map((row) => row.id)),
    ).toEqual(['person']);
    expect(view.botReviewRequests.map((row) => row.id)).toEqual([
      'bump',
      'patch',
    ]);
  });
});

describe('GithubFeedView.unfilteredReviewQueue', () => {
  const later = new Date('2026-11-27T14:00:00Z');
  const feed = SampleFeed.feed({
    connections: [
      SampleFeed.connection(),
      SampleFeed.connection({ id: 'c-other', accountLogin: 'other-org' }),
    ],
    reviewRequests: [
      SampleFeed.asked({ id: 'first', connectionIds: ['c-acme'] }),
      SampleFeed.asked({
        id: 'elsewhere',
        connectionIds: ['c-other'],
        snoozedUntil: later,
      }),
    ],
  });
  const overrides = new Map<string, SnoozeOverride>([
    ['elsewhere', { snoozedUntil: later, feedSaid: null, headSha: 'abc123' }],
  ]);
  const view = new GithubFeedView({
    feed,
    account: 'acme-labs',
    now: new Date('2026-11-27T12:00:00Z'),
  });

  it('names an override outside the selected account as settled once the feed has moved past its feedSaid', () => {
    expect(
      ReviewQueueLayout.settledIds({
        queue: view.unfilteredReviewQueue(),
        overrides,
      }),
    ).toEqual(['elsewhere']);
  });

  it('leaves the filtered queue and the Review requests count on the selected account', () => {
    expect(
      ReviewQueueLayout.settledIds({ queue: view.reviewQueue(), overrides }),
    ).toEqual([]);
    expect(view.tabs.find((tab) => tab.key === 'review')?.count).toBe(1);
  });
});
