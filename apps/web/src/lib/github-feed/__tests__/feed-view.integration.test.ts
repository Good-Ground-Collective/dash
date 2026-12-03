import { describe, expect, it } from 'vitest';
import { GithubFeedView } from '#lib/github-feed/feed-view.ts';
import { SampleFeed } from '#lib/github-feed/__tests__/support/sample-feed.ts';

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
