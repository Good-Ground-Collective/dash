import type {
  GithubFeed,
  GithubFeedConnection,
  GithubFeedDefaultBranch,
  GithubFeedUnreadableRepository,
} from '#lib/api/github-feed-contracts.ts';

/** Which connection read a repository: the Dash GitHub App, or a guest token. */
export interface ConnectionLabel {
  kind: GithubFeedConnection['kind'];
  /** “Guest · night-shift” or “App · acme-labs”. */
  text: string;
}

/** A repository to edit: its latest default branch, or an empty one for a repository whose branch was never read. */
export interface EditableRepository {
  branch: GithubFeedDefaultBranch;
  unreadableReason: string | null;
}

/** A repository the Watched checks list shows: what Dash read of its default branch, and why a token could not read some of it. */
export interface RepositorySource {
  fullName: string;
  branch: GithubFeedDefaultBranch | null;
  unreadable: GithubFeedUnreadableRepository | null;
}

/** The repositories of a feed as one list: those read in full, those only partly readable, and those never read, each once, by name. */
export class RepositorySources {
  static of(feed: GithubFeed): RepositorySource[] {
    const unreadable = new Map(
      feed.unreadableRepositories.map((repository) => [
        repository.repository.fullName,
        repository,
      ]),
    );
    const read = feed.defaultBranches.map((branch) => ({
      fullName: branch.repository.fullName,
      branch,
      unreadable: unreadable.get(branch.repository.fullName) ?? null,
    }));
    const readNames = new Set(read.map(({ fullName }) => fullName));
    const unread = feed.unreadableRepositories
      .filter(({ repository }) => !readNames.has(repository.fullName))
      .map((repository) => ({
        fullName: repository.repository.fullName,
        branch: null,
        unreadable: repository,
      }));
    return [...read, ...unread].toSorted((left, right) =>
      left.fullName.localeCompare(right.fullName),
    );
  }

  static label(connection: GithubFeedConnection): ConnectionLabel {
    return {
      kind: connection.kind,
      text: `${connection.kind === 'guest' ? 'Guest' : 'App'} · ${connection.accountLogin}`,
    };
  }

  /** The names of the watched checks, “Nothing watched”, or “Checks not read” when no head was read. */
  static watching(source: RepositorySource): string {
    if (source.branch === null) {
      return 'Checks not read';
    }
    const watched = source.branch.checks.filter((check) => check.watched);
    return watched.length === 0
      ? 'Nothing watched'
      : watched.map((check) => check.name).join(', ');
  }

  static editable(source: RepositorySource): EditableRepository {
    return {
      branch: source.branch ?? RepositorySources.unreadBranch(source),
      unreadableReason: source.unreadable?.reason ?? null,
    };
  }

  private static unreadBranch(
    source: RepositorySource,
  ): GithubFeedDefaultBranch {
    return {
      repository: source.unreadable?.repository ?? {
        fullName: source.fullName,
        url: `https://github.com/${source.fullName}`,
      },
      connectionIds: source.unreadable?.connectionIds ?? [],
      branch: '',
      headSha: '',
      state: null,
      watchedState: 'none',
      checksTruncated: false,
      checks: [],
    };
  }
}
