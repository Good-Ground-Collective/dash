import { describe, expect, it } from 'vitest';
import { GithubFeedView } from '#lib/github-feed/feed-view.ts';
import {
  ReviewQueueLayout,
  type SnoozeOverride,
} from '#lib/review-queue/review-queue-layout.ts';
import { SampleFeed } from '#lib/github-feed/__tests__/support/sample-feed.ts';

const now = new Date('2026-11-27T12:00:00Z');
const later = new Date('2026-11-27T14:00:00Z');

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

class Queue {
  static feedSaying(snoozedUntil: Date | null, headSha = 'abc123') {
    return SampleFeed.feed({
      connections: [SampleFeed.connection()],
      reviewRequests: [
        SampleFeed.asked({
          id: 'first',
          createdAt: new Date('2026-11-20T08:00:00Z'),
          snoozedUntil,
          headSha,
        }),
      ],
    });
  }

  static contents(source: typeof feed) {
    const view = new GithubFeedView({ feed: source, now });
    return {
      groups: view.groups,
      fromBots: view.botReviewRequests,
      snoozed: view.snoozedReviewRequests,
    };
  }

  static of(overrides: [string, SnoozeOverride][]) {
    const view = new GithubFeedView({ feed, now });
    return ReviewQueueLayout.apply({
      queue: {
        groups: view.groups,
        fromBots: view.botReviewRequests,
        snoozed: view.snoozedReviewRequests,
      },
      overrides: new Map(overrides),
      now,
    });
  }

  static ids(rows: { id: string }[]): string[] {
    return rows.map((row) => row.id);
  }
}

describe('ReviewQueueLayout.apply', () => {
  it('returns the feed’s queue untouched with no overrides', () => {
    const view = new GithubFeedView({ feed, now });
    const queue = {
      groups: view.groups,
      fromBots: view.botReviewRequests,
      snoozed: view.snoozedReviewRequests,
    };

    expect(ReviewQueueLayout.apply({ queue, overrides: new Map(), now })).toBe(
      queue,
    );
  });

  it('moves a request snoozed now into the Snoozed section at once', () => {
    const queue = Queue.of([
      ['first', { snoozedUntil: later, feedSaid: null, headSha: 'abc123' }],
    ]);

    expect(Queue.ids(queue.groups.flatMap((group) => group.rows))).toEqual([
      'second',
    ]);
    expect(Queue.ids(queue.snoozed)).toEqual(['first', 'asleep']);
  });

  it('returns an unsnoozed request to its group in age order', () => {
    const queue = Queue.of([
      ['asleep', { snoozedUntil: null, feedSaid: later, headSha: 'abc123' }],
    ]);

    expect(Queue.ids(queue.groups.flatMap((group) => group.rows))).toEqual([
      'first',
      'asleep',
      'second',
    ]);
    expect(queue.snoozed).toEqual([]);
  });
});

describe('ReviewQueueLayout.settledIds', () => {
  it('does not snooze a woken request again when the feed returns to what it said before the snooze', () => {
    const override: SnoozeOverride = {
      snoozedUntil: later,
      feedSaid: null,
      headSha: 'abc123',
    };
    const overrides = new Map([['first', override]]);
    const asleep = ReviewQueueLayout.apply({
      queue: Queue.contents(Queue.feedSaying(later)),
      overrides,
      now,
    });
    expect(Queue.ids(asleep.snoozed)).toContain('first');

    for (const id of ReviewQueueLayout.settledIds({
      queue: Queue.contents(Queue.feedSaying(later)),
      overrides,
    })) {
      overrides.delete(id);
    }
    const woken = ReviewQueueLayout.apply({
      queue: Queue.contents(Queue.feedSaying(null)),
      overrides,
      now,
    });

    expect(Queue.ids(woken.groups.flatMap((group) => group.rows))).toContain(
      'first',
    );
    expect(Queue.ids(woken.snoozed)).not.toContain('first');
  });
});

describe('ReviewQueueLayout.settledIds against the feed', () => {
  it('keeps an override while the feed still says what it said when the person acted', () => {
    expect(
      ReviewQueueLayout.settledIds({
        queue: Queue.contents(Queue.feedSaying(null)),
        overrides: new Map([
          ['first', { snoozedUntil: later, feedSaid: null, headSha: 'abc123' }],
        ]),
      }),
    ).toEqual([]);
  });

  it('spends an override once the row has moved to another head while the feed still says null', () => {
    const overrides = new Map<string, SnoozeOverride>([
      ['first', { snoozedUntil: later, feedSaid: null, headSha: 'old' }],
    ]);
    const queue = Queue.contents(Queue.feedSaying(null, 'new'));

    const settled = ReviewQueueLayout.settledIds({ queue, overrides });
    for (const id of settled) overrides.delete(id);
    const after = ReviewQueueLayout.apply({ queue, overrides, now });

    expect(settled).toEqual(['first']);
    expect(Queue.ids(after.groups.flatMap((group) => group.rows))).toEqual([
      'first',
    ]);
    expect(after.snoozed).toEqual([]);
  });

  it('spends an override once the feed says something else', () => {
    expect(
      ReviewQueueLayout.settledIds({
        queue: Queue.contents(Queue.feedSaying(later)),
        overrides: new Map([
          ['first', { snoozedUntil: later, feedSaid: null, headSha: 'abc123' }],
        ]),
      }),
    ).toEqual(['first']);
  });

  it('names a spent override from the queue the view builds, and counts the row awake once it is removed', () => {
    const view = new GithubFeedView({ feed: Queue.feedSaying(later), now });
    const overrides = new Map<string, SnoozeOverride>([
      ['first', { snoozedUntil: later, feedSaid: null, headSha: 'abc123' }],
    ]);

    const settled = ReviewQueueLayout.settledIds({
      queue: view.reviewQueue(),
      overrides,
    });
    for (const id of settled) overrides.delete(id);

    expect(settled).toEqual(['first']);
    expect(
      ReviewQueueLayout.groupedCount({
        queue: new GithubFeedView({
          feed: Queue.feedSaying(null),
          now,
        }).reviewQueue(),
        overrides,
        now,
      }),
    ).toBe(1);
  });
});

describe('ReviewQueueLayout with the person’s own snoozes', () => {
  it('records the feed’s own wake time on a row the person has snoozed ahead of the feed', () => {
    const snoozed = ReviewQueueLayout.apply({
      queue: Queue.contents(Queue.feedSaying(null)),
      overrides: new Map([
        ['first', { snoozedUntil: later, feedSaid: null, headSha: 'abc123' }],
      ]),
      now,
    }).snoozed.find((row) => row.id === 'first');

    expect(snoozed?.queue).toMatchObject({
      snoozedUntil: later,
      feedSnoozedUntil: null,
    });
  });

  it('puts an unsnoozed row back in its group when the feed has not yet reported its snooze', () => {
    const queue = Queue.of([
      ['asleep', { snoozedUntil: null, feedSaid: later, headSha: 'abc123' }],
    ]);

    expect(queue.snoozed).toEqual([]);
    expect(Queue.ids(queue.groups.flatMap((group) => group.rows))).toContain(
      'asleep',
    );
  });
});

describe('ReviewQueueLayout.groupedCount', () => {
  const count = (
    source: typeof feed,
    overrides: [string, SnoozeOverride][],
  ): number =>
    ReviewQueueLayout.groupedCount({
      queue: new GithubFeedView({ feed: source, now }).reviewQueue(),
      overrides: new Map(overrides),
      now,
    });

  it('matches the feed with no overrides, which is also what a failed snooze leaves', () => {
    expect(count(feed, [])).toBe(2);
  });

  it('drops by one the moment a request is snoozed', () => {
    expect(
      count(feed, [
        ['first', { snoozedUntil: later, feedSaid: null, headSha: 'abc123' }],
      ]),
    ).toBe(1);
  });

  it('rises by one the moment a request is unsnoozed', () => {
    expect(
      count(feed, [
        ['asleep', { snoozedUntil: null, feedSaid: later, headSha: 'abc123' }],
      ]),
    ).toBe(3);
  });

  describe('with requests from bots', () => {
    const botFeed = SampleFeed.feed({
      connections: [SampleFeed.connection()],
      reviewRequests: [
        SampleFeed.asked({ id: 'person' }),
        SampleFeed.asked({ id: 'bump', author: 'bumpbot', authorIsBot: true }),
        SampleFeed.asked({
          id: 'bump-asleep',
          author: 'patchbot[bot]',
          authorIsBot: true,
          snoozedUntil: later,
        }),
      ],
    });

    it('does not count an awake bot request', () => {
      expect(count(botFeed, [])).toBe(1);
    });

    it('does not count a snoozed bot request once it is unsnoozed', () => {
      expect(
        count(botFeed, [
          [
            'bump-asleep',
            { snoozedUntil: null, feedSaid: later, headSha: 'abc123' },
          ],
        ]),
      ).toBe(1);
    });
  });
});
