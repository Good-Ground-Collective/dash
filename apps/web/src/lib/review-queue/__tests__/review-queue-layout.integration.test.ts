import { describe, expect, it } from 'vitest';
import { GithubFeedView } from '#lib/github-feed/feed-view.ts';
import {
  ReviewQueueLayout,
  type SnoozeOverride,
} from '#lib/review-queue/review-queue-layout.ts';
import { SampleFeed } from '#lib/github-feed/__tests__/support/sample-feed.ts';

const now = new Date('2026-11-27T12:00:00Z');
const later = new Date('2026-11-27T14:00:00Z');

class BotQueue {
  static of(props: {
    feed: ReturnType<typeof SampleFeed.feed>;
    overrides: [string, SnoozeOverride][];
  }) {
    const view = new GithubFeedView({ feed: props.feed, now });
    return ReviewQueueLayout.apply({
      queue: {
        groups: view.groups,
        fromBots: view.botReviewRequests,
        snoozed: view.snoozedReviewRequests,
      },
      overrides: new Map(props.overrides),
      now,
    });
  }

  static ids(rows: { id: string }[]): string[] {
    return rows.map((row) => row.id);
  }
}

const feed = SampleFeed.feed({
  connections: [SampleFeed.connection()],
  reviewRequests: [
    SampleFeed.asked({
      id: 'first',
      createdAt: new Date('2026-11-20T08:00:00Z'),
    }),
    SampleFeed.asked({
      id: 'second',
      createdAt: new Date('2026-11-21T08:00:00Z'),
    }),
    SampleFeed.asked({
      id: 'asleep',
      createdAt: new Date('2026-11-20T09:00:00Z'),
      snoozedUntil: later,
    }),
  ],
});

const mixedFeed = SampleFeed.feed({
  connections: [SampleFeed.connection()],
  reviewRequests: [
    SampleFeed.asked({
      id: 'person',
      createdAt: new Date('2026-11-20T08:00:00Z'),
    }),
    SampleFeed.asked({
      id: 'bump-new',
      author: 'bumpbot',
      authorIsBot: true,
      createdAt: new Date('2026-11-22T08:00:00Z'),
    }),
    SampleFeed.asked({
      id: 'bump-old',
      author: 'patchbot[bot]',
      createdAt: new Date('2026-11-21T08:00:00Z'),
    }),
  ],
});

describe('ReviewQueueLayout.apply with requests from bots', () => {
  it('keeps bot requests out of the groups and lists them oldest first', () => {
    const queue = BotQueue.of({
      feed: mixedFeed,
      overrides: [
        ['person', { snoozedUntil: null, feedSaid: null, headSha: 'abc123' }],
      ],
    });

    expect(BotQueue.ids(queue.groups.flatMap((group) => group.rows))).toEqual([
      'person',
    ]);
    expect(BotQueue.ids(queue.fromBots)).toEqual(['bump-old', 'bump-new']);
  });

  it('moves a bot request snoozed now to Snoozed and leaves the others in Dependency updates', () => {
    const queue = BotQueue.of({
      feed: mixedFeed,
      overrides: [
        [
          'bump-new',
          { snoozedUntil: later, feedSaid: null, headSha: 'abc123' },
        ],
      ],
    });

    expect(BotQueue.ids(queue.snoozed)).toEqual(['bump-new']);
    expect(BotQueue.ids(queue.fromBots)).toEqual(['bump-old']);
  });

  it('returns a bot request unsnoozed to Dependency updates, not to a group', () => {
    const sleeping = SampleFeed.feed({
      connections: [SampleFeed.connection()],
      reviewRequests: [
        SampleFeed.asked({
          id: 'bump',
          author: 'bumpbot',
          authorIsBot: true,
          snoozedUntil: later,
        }),
      ],
    });

    const queue = BotQueue.of({
      feed: sleeping,
      overrides: [
        ['bump', { snoozedUntil: null, feedSaid: later, headSha: 'abc123' }],
      ],
    });

    expect(BotQueue.ids(queue.fromBots)).toEqual(['bump']);
    expect(queue.snoozed).toEqual([]);
    expect(queue.groups).toMatchObject([{ key: 'reviewRequests', rows: [] }]);
  });
});

describe('ReviewQueueLayout.apply with several overrides', () => {
  it('shows the empty card when every request is snoozed', () => {
    const queue = BotQueue.of({
      feed,
      overrides: [
        ['first', { snoozedUntil: later, feedSaid: null, headSha: 'abc123' }],
        ['second', { snoozedUntil: later, feedSaid: null, headSha: 'abc123' }],
        ['asleep', { snoozedUntil: later, feedSaid: later, headSha: 'abc123' }],
      ],
    });

    expect(queue.groups).toMatchObject([{ key: 'reviewRequests', rows: [] }]);
  });

  it('believes the feed again once it no longer says what it said when the person acted', () => {
    const queue = BotQueue.of({
      feed,
      overrides: [
        [
          'asleep',
          {
            snoozedUntil: null,
            feedSaid: new Date('2026-11-27T13:00:00Z'),
            headSha: 'abc123',
          },
        ],
      ],
    });

    expect(BotQueue.ids(queue.snoozed)).toEqual(['asleep']);
  });

  it('lets an override lapse with the page clock', () => {
    const view = new GithubFeedView({ feed, now });
    const queue = ReviewQueueLayout.apply({
      queue: {
        groups: view.groups,
        fromBots: view.botReviewRequests,
        snoozed: view.snoozedReviewRequests,
      },
      overrides: new Map([
        ['first', { snoozedUntil: later, feedSaid: null, headSha: 'abc123' }],
      ]),
      now: new Date('2026-11-27T14:00:00Z'),
    });

    expect(BotQueue.ids(queue.groups.flatMap((group) => group.rows))).toContain(
      'first',
    );
  });
});
