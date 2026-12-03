import { describe, expect, it } from 'vitest';
import { ReviewRequestGroups } from '#lib/review-queue/review-request-groups.ts';
import { SampleFeed } from '#lib/github-feed/__tests__/support/sample-feed.ts';

const now = new Date('2026-11-27T12:00:00Z');

describe('ReviewRequestGroups.isFromBot', () => {
  it.each([
    ['a flagged author', { author: 'bumpbot', authorIsBot: true }, true],
    ['a login ending in [bot]', { author: 'bumpbot[bot]' }, true],
    ['a person', { author: 'grace' }, false],
    ['a deleted account', { author: null }, false],
  ])('reads %s', (_name, overrides, expected) => {
    expect(ReviewRequestGroups.isFromBot(SampleFeed.pull(overrides))).toBe(
      expected,
    );
  });
});

describe('ReviewRequestGroups.split requests from bots', () => {
  it('sets bot requests apart from every group, whatever their placement', () => {
    const groups = ReviewRequestGroups.split(
      [
        SampleFeed.asked({ id: 'person' }),
        SampleFeed.asked({ id: 'bump', author: 'bumpbot', authorIsBot: true }),
        SampleFeed.asked({
          id: 'bump-draft',
          author: 'patchbot[bot]',
          draft: true,
        }),
      ],
      now,
    );

    expect(groups.fromBots.map((pull) => pull.id)).toEqual([
      'bump',
      'bump-draft',
    ]);
    expect(groups.needsHuman.map((pull) => pull.id)).toEqual(['person']);
    expect(groups.waitingOnAuthor).toEqual([]);
  });

  it('keeps a snoozed bot request in snoozed until it wakes', () => {
    const pull = SampleFeed.asked({
      id: 'bump',
      author: 'bumpbot',
      authorIsBot: true,
      snoozedUntil: new Date('2026-11-27T12:30:00Z'),
    });

    const asleep = ReviewRequestGroups.split([pull], now);
    const awake = ReviewRequestGroups.split(
      [pull],
      new Date('2026-11-27T12:30:00Z'),
    );

    expect(asleep.snoozed).toHaveLength(1);
    expect(asleep.fromBots).toEqual([]);
    expect(awake.fromBots).toHaveLength(1);
    expect(awake.snoozed).toEqual([]);
  });
});
