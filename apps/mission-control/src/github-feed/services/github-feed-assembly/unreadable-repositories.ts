import type { GithubFeedUnreadableRepository } from '#src/github-feed/contracts/github-feed.ts';

/** One connection's repositories whose default branch or checks its token could not read, and the ones it read in full. */
export interface ConnectionReach {
  unreadable: readonly GithubFeedUnreadableRepository[];
  readInFull: ReadonlySet<string>;
}

/** The repositories no connection could read, as the Watched checks list shows them. */
export class UnreadableRepositories {
  /** A repository one connection could not read appears once, naming every connection that could not, unless another connection read it in full. By repository name. */
  static merge(
    reaches: readonly ConnectionReach[],
  ): GithubFeedUnreadableRepository[] {
    const readInFull = new Set(
      reaches.flatMap((reach) => [...reach.readInFull]),
    );
    const merged = new Map<string, GithubFeedUnreadableRepository>();
    for (const repository of reaches.flatMap((reach) => reach.unreadable)) {
      const { fullName } = repository.repository;
      if (readInFull.has(fullName)) {
        continue;
      }

      const kept = merged.get(fullName);
      merged.set(fullName, {
        ...(kept ?? repository),
        connectionIds: [
          ...new Set([
            ...(kept?.connectionIds ?? []),
            ...repository.connectionIds,
          ]),
        ].toSorted(),
      });
    }
    return [...merged.values()].toSorted((left, right) =>
      left.repository.fullName.localeCompare(right.repository.fullName),
    );
  }
}
