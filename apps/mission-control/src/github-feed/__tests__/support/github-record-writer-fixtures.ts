import { GithubFeedFixtures } from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { ActivityRecords } from '#src/github-feed/services/activity-records/activity-records.ts';

export const mergedAt = '2026-11-26T09:00:00Z';
export const merged = ActivityRecords.from({
  activity: {
    ...GithubFeedFixtures.activity(),
    mergedPullRequests: [
      GithubFeedFixtures.mergedPullRequest({ number: 3, mergedAt }),
    ],
    releases: [GithubFeedFixtures.release({ id: 'v1', publishedAt: mergedAt })],
  },
  viewerLogin: 'ada',
});
export const withTwoRepositories = {
  ...merged,
  releases: [
    ...merged.releases,
    ...merged.releases.map((release) => ({
      ...release,
      nodeId: 'REL_other',
      repositoryNodeId: 'R_other',
    })),
  ],
};
