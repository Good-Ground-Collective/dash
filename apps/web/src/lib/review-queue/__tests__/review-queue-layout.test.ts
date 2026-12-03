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
  static of(overrides: [string, SnoozeOverride][]) {
    const view = new GithubFeedView({ feed, now });
    return ReviewQueueLayout.apply({
      queue: { groups: view.groups, snoozed: view.snoozedReviewRequests },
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
      snoozed: view.snoozedReviewRequests,
    };

    expect(ReviewQueueLayout.apply({ queue, overrides: new Map(), now })).toBe(
      queue,
    );
  });

  it('moves a request snoozed now into the Snoozed section at once', () => {
    const queue = Queue.of([
      ['first', { snoozedUntil: later, feedSaid: null }],
    ]);

    expect(Queue.ids(queue.groups.flatMap((group) => group.rows))).toEqual([
      'second',
    ]);
    expect(Queue.ids(queue.snoozed)).toEqual(['first', 'asleep']);
  });

  it('returns an unsnoozed request to its group in age order', () => {
    const queue = Queue.of([
      ['asleep', { snoozedUntil: null, feedSaid: later }],
    ]);

    expect(Queue.ids(queue.groups.flatMap((group) => group.rows))).toEqual([
      'first',
      'asleep',
      'second',
    ]);
    expect(queue.snoozed).toEqual([]);
  });

  it('shows the empty card when every request is snoozed', () => {
    const queue = Queue.of([
      ['first', { snoozedUntil: later, feedSaid: null }],
      ['second', { snoozedUntil: later, feedSaid: null }],
      ['asleep', { snoozedUntil: later, feedSaid: later }],
    ]);

    expect(queue.groups).toMatchObject([{ key: 'reviewRequests', rows: [] }]);
  });

  it('believes the feed again once it no longer says what it said when the person acted', () => {
    const queue = Queue.of([
      [
        'asleep',
        { snoozedUntil: null, feedSaid: new Date('2026-11-27T13:00:00Z') },
      ],
    ]);

    expect(Queue.ids(queue.snoozed)).toEqual(['asleep']);
  });

  it('lets an override lapse with the page clock', () => {
    const view = new GithubFeedView({ feed, now });
    const queue = ReviewQueueLayout.apply({
      queue: { groups: view.groups, snoozed: view.snoozedReviewRequests },
      overrides: new Map([['first', { snoozedUntil: later, feedSaid: null }]]),
      now: new Date('2026-11-27T14:00:00Z'),
    });

    expect(Queue.ids(queue.groups.flatMap((group) => group.rows))).toContain(
      'first',
    );
  });
});
