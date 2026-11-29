import { vi } from 'vitest';

import {
  adaId,
  fixedNow,
  GithubFeedFixtures,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import type { GithubFeedHarness } from '#src/github-feed/__tests__/support/github-feed-harness.ts';
import { ServedGithubFeed } from '#src/github-feed/__tests__/support/served-github-feed.ts';

type ReleaseRead = ReturnType<
  typeof GithubFeedFixtures.activity
>['releaseReads'][number];

/** A feed with a release in `acme/app` and one in `acme/other`, re-read after GitHub reports `releaseRead` for `acme/app`. */
export class DeletedReleases {
  static async feedAfter(releaseRead: ReleaseRead) {
    const harness = await ServedGithubFeed.synced();
    const other = {
      ...GithubFeedFixtures.activity().repositories[0]!,
      externalId: 'R_other',
      fullName: 'acme/other',
      url: 'https://github.com/acme/other',
    };
    const repositories = [...GithubFeedFixtures.activity().repositories, other];
    await DeletedReleases.seed(harness, repositories);
    vi.setSystemTime(new Date(fixedNow.getTime() + 15 * 60_000));

    await ServedGithubFeed.reread(harness, {
      repositories,
      releases: [],
      releaseReads: [releaseRead],
    });
    return ServedGithubFeed.feedOf(harness, adaId);
  }

  private static async seed(
    harness: GithubFeedHarness,
    repositories: ReturnType<
      typeof GithubFeedFixtures.activity
    >['repositories'],
  ) {
    await ServedGithubFeed.reread(harness, {
      repositories,
      mergedPullRequests: [
        GithubFeedFixtures.mergedPullRequest({
          number: 3,
          mergedAt: '2026-11-26T09:00:00Z',
        }),
      ],
      releases: [
        GithubFeedFixtures.release({
          id: 'v1.0.0',
          publishedAt: '2026-11-26T07:00:00Z',
        }),
        GithubFeedFixtures.release({
          id: 'other-v1.0.0',
          publishedAt: '2026-11-26T07:30:00Z',
          repositoryId: 'R_other',
        }),
      ],
    });
  }
}
