import type { GithubFeed } from '#src/github-feed/contracts/github-feed.ts';

/** The ids of the items a feed holds as the reader's own. */
export class PersonalFeed {
  static of(feed: GithubFeed) {
    const ids = (items: readonly { id: string }[]) =>
      items.map(({ id }) => id).toSorted();
    return {
      reviewRequests: ids(feed.reviewRequests),
      myPullRequests: ids(feed.myPullRequests),
      recentMerges: ids(feed.recentMerges),
      assignedIssues: ids(feed.assignedIssues),
    };
  }
}
