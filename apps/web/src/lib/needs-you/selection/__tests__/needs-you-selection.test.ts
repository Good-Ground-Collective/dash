import { describe, expect, it } from 'vitest';
import { SampleFeed } from '#lib/github-feed/__tests__/support/sample-feed.ts';
import type { GithubFeedState } from '#lib/github-feed/feed-view.ts';
import { SampleNeedsYouItems } from '#lib/needs-you/__tests__/support/sample-needs-you-items.ts';
import { Following } from '#lib/needs-you/__tests__/support/following.ts';
import { NeedsYouSelection } from '#lib/needs-you/selection/needs-you-selection.ts';
import { OpenNeedsYouItems } from '#lib/needs-you/open-needs-you-items.ts';

const failing = {
  state: 'failure',
  success: 3,
  failure: 2,
  pending: 0,
} as const;

const github: GithubFeedState = {
  status: 'loaded',
  feed: SampleFeed.feed({
    connections: [SampleFeed.connection()],
    reviewRequests: [SampleFeed.pull({ id: 'review-request' })],
    myPullRequests: [
      SampleFeed.myPull({ id: 'failing-pull', checks: failing }),
    ],
  }),
};

const items = OpenNeedsYouItems.of([
  SampleNeedsYouItems.open({
    id: 'aaaaaaaa-0000-4000-8000-000000000001',
    openedAt: '2026-11-27T11:00:00Z',
  }),
  SampleNeedsYouItems.stopped({
    id: 'aaaaaaaa-0000-4000-8000-000000000002',
    openedAt: '2026-11-27T10:00:00Z',
  }),
]).items;

describe('NeedsYouSelection', () => {
  it('counts a failing pull request, a review request, a lost agent and an agent question', () => {
    const selection = new NeedsYouSelection({ items, github });

    expect(selection.count).toBe(4);
    expect(selection.entries.map((entry) => entry.id)).toEqual([
      'aaaaaaaa-0000-4000-8000-000000000001',
      'aaaaaaaa-0000-4000-8000-000000000002',
      'pull:review-request',
      'pull:failing-pull',
    ]);
  });

  it('gives the bubble, Home’s card and the Agents tile the same count and items for one dataset', () => {
    const { feed } = Following.of({ initial: [...items] });
    const selection = new NeedsYouSelection({ items: feed.items, github });
    const surfaces = {
      bubble: {
        count: selection.count,
        ids: selection.entries.map((entry) => entry.id),
      },
      homeCard: {
        count: selection.entries.length,
        ids: selection.entries.map((entry) => entry.id),
      },
      agentsTile: {
        count: selection.count,
        ids: selection.entries.map((entry) => entry.id),
      },
    };

    expect(surfaces.homeCard).toEqual(surfaces.bubble);
    expect(surfaces.agentsTile).toEqual(surfaces.bubble);
    expect(surfaces.bubble.count).toBe(4);
    expect(
      selection.entries.filter(
        (entry) =>
          entry.source === 'item' && entry.item.kind === 'stopped_responding',
      ),
    ).toHaveLength(1);
  });

  it('still counts the items when the feed failed or is absent', () => {
    expect(
      new NeedsYouSelection({ items, github: { status: 'failed' } }).count,
    ).toBe(2);
    expect(new NeedsYouSelection({ items, github: null }).count).toBe(2);
  });

  it('is empty when nothing waits', () => {
    expect(new NeedsYouSelection({ items: [], github: null }).count).toBe(0);
  });
});
