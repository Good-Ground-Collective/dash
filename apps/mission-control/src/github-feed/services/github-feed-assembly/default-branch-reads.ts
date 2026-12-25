import type { GithubFeedDefaultBranch } from '#src/github-feed/contracts/github-feed.ts';

/** One connection's copy of a repository's default branch. */
export interface DefaultBranchRead {
  branch: GithubFeedDefaultBranch;
  syncedAt: string | null;
  /** Whether the person reading the feed made the connection. */
  own: boolean;
  /** Whether the connection's token could read the branch and its checks. */
  inFull: boolean;
}

/** The default branches several connections read, one for each repository. */
export class DefaultBranchReads {
  /**
   * Each repository once, with the ids of every connection that read it, by repository name.
   * The reader's own copy is kept before anyone else's, unless their token could not read it
   * in full and somebody else's could. Among equals the connection synced most recently wins,
   * and one never synced counts as oldest.
   */
  static merge(reads: readonly DefaultBranchRead[]): GithubFeedDefaultBranch[] {
    const byName = Map.groupBy(
      reads,
      ({ branch }) => branch.repository.fullName,
    );
    return [...byName.values()]
      .flatMap((copies) => {
        const kept = DefaultBranchReads.preferred(copies);
        if (kept === undefined) {
          return [];
        }
        const connectionIds = new Set(
          copies.flatMap(({ branch }) => branch.connectionIds),
        );
        return [
          { ...kept.branch, connectionIds: [...connectionIds].toSorted() },
        ];
      })
      .toSorted((left, right) =>
        left.repository.fullName.localeCompare(right.repository.fullName),
      );
  }

  private static preferred(
    copies: readonly DefaultBranchRead[],
  ): DefaultBranchRead | undefined {
    const own = DefaultBranchReads.latest(copies.filter((copy) => copy.own));
    const others = copies.filter((copy) => !copy.own);
    if (own === undefined) {
      return DefaultBranchReads.latest(others);
    }
    if (own.inFull) {
      return own;
    }
    return (
      DefaultBranchReads.latest(others.filter((copy) => copy.inFull)) ?? own
    );
  }

  private static latest(
    copies: readonly DefaultBranchRead[],
  ): DefaultBranchRead | undefined {
    return copies.toSorted((left, right) =>
      (right.syncedAt ?? '').localeCompare(left.syncedAt ?? ''),
    )[0];
  }
}
