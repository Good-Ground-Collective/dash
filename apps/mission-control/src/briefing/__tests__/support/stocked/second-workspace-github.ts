import { GithubFeedFixtures } from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';

export const elsewhere = '00000000-0000-4000-8000-00000000000c';

/** A second connection with a review request and a pull request of Ada's that the founding one doesn't have. */
export const elsewhereActivity = {
  ...GithubFeedFixtures.activity(),
  reviewRequests: [GithubFeedFixtures.pullRequest({ number: 3 })],
  authoredPullRequests: [
    GithubFeedFixtures.pullRequest({
      number: 4,
      author: 'ada',
      requestedReviewers: [],
    }),
  ],
};
export const elsewhereConnection = {
  connectionId: '30000000-0000-4000-8000-00000000000c',
  workspaceId: elsewhere,
};
