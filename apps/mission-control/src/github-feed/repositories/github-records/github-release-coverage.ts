import { and, eq, gt, inArray, type SQL } from 'drizzle-orm';

import type { GithubReleaseRead } from '#src/github-feed/contracts/github-records.ts';
import { githubReleaseTable } from '#src/github-feed/repositories/github-records/github-records-table.ts';

/** Which stored releases a read saw the repository's releases for, as conditions on `githubReleaseTable`. */
export class GithubReleaseCoverage {
  /**
   * Matches releases a read covered. A partial read cannot establish coverage of ties at its oldest
   * creation time, but a release it returned that is not among the published ones is a draft now, or outside
   * the window.
   */
  static of(releaseReads: readonly GithubReleaseRead[]): (SQL | undefined)[] {
    return releaseReads.flatMap((read) => {
      const { repositoryNodeId, oldestCreatedAt, returnedIds } = read;
      const repository = eq(
        githubReleaseTable.repositoryNodeId,
        repositoryNodeId,
      );
      const newer =
        oldestCreatedAt === null
          ? []
          : [gt(githubReleaseTable.createdAt, new Date(oldestCreatedAt))];
      return read.exhaustive
        ? [repository]
        : [...newer, inArray(githubReleaseTable.nodeId, returnedIds)].map(
            (match) => and(repository, match),
          );
    });
  }
}
