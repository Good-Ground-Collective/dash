import { describe, expect, it } from 'vitest';

import {
  BriefingWorld,
  briefedPersonId,
} from '#src/briefing/__tests__/support/briefing-world.ts';
import { GithubFeedFixtures } from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { fixedNow } from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

describe('BriefingGithubSections review requests', () => {
  it('counts and lists only the review requests a person wrote', async () => {
    const world = new BriefingWorld();
    await world.storeObjectives();
    await world.storeGithub({
      ...GithubFeedFixtures.activity(),
      reviewRequests: [
        GithubFeedFixtures.pullRequest({ number: 101, author: 'grace' }),
        GithubFeedFixtures.pullRequest({
          number: 102,
          author: 'bumpbot',
          authorIsBot: true,
        }),
        GithubFeedFixtures.pullRequest({
          number: 103,
          author: 'patchbot[bot]',
        }),
      ],
    });

    const digest = await world.snapshot().of({
      userId: briefedPersonId,
      workspaceId: foundingWorkspaceId,
      now: fixedNow,
      previousBriefingAt: null,
    });

    expect(digest.counts.reviewRequests).toBe(1);
    expect(digest.github.reviewRequests.map((pull) => pull.number)).toEqual([
      101,
    ]);
  });
});
