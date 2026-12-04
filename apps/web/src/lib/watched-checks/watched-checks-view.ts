import { z } from 'zod';
import type {
  GithubFeed,
  GithubFeedConnection,
  GithubFeedDefaultBranch,
  WatchedState,
} from '#lib/api/github-feed-contracts.ts';
import type { WatchedChecks } from '#lib/api/watched-checks/watched-checks-contracts.ts';
import {
  type ConnectionLabel,
  type EditableRepository,
  type RepositorySource,
  RepositorySources,
} from '#lib/watched-checks/repository-sources.ts';
import { WatchPattern } from '#lib/watched-checks/watch-pattern.ts';

export const repositoryFilters = [
  'all',
  'custom',
  'failing',
  'nothing-watched',
  'cant-read',
] as const;

export type RepositoryFilter = (typeof repositoryFilters)[number];

/** What the page got from Mission Control: the feed and the person's choices, or `failed` when either didn't answer. */
export type WatchedChecksState =
  | { status: 'loaded'; feed: GithubFeed; chosen: WatchedChecks }
  | { status: 'failed' };

export interface RuleRow {
  id: string;
  /** The repositories the rule covers. */
  repositories: string;
  pattern: string;
  meaning: string;
  /** “matches in 3 repos”. */
  reach: string;
}

export interface RepositoryRow {
  fullName: string;
  owner: string;
  name: string;
  /** The names of the watched checks, or “Nothing watched”. */
  watching: string;
  watchedState: WatchedState | 'unreadable';
  stateLabel: string;
  /** Why the token could not read the repository, or null when it could. */
  unreadableReason: string | null;
  /** The repository has exceptions of its own to the rules. */
  custom: boolean;
  connections: ConnectionLabel[];
}

/** What a connection says about how far its last read reached into the repositories the rules cover. */
export interface ReachNotice {
  connection: ConnectionLabel;
  text: string;
}

/** What a connection says about how far its last read reached into the repositories the rules cover. */
export interface ReachNotice {
  connection: ConnectionLabel;
  text: string;
}

export interface FilterOption {
  filter: RepositoryFilter;
  label: string;
  count: number;
}

const stateLabels = {
  failing: 'Failing',
  pending: 'Pending',
  passing: 'Passing',
  none: 'Nothing watched',
  unreadable: 'Can’t read',
} satisfies Record<WatchedState | 'unreadable', string>;

const filterLabels = {
  all: 'All',
  custom: 'Custom',
  failing: 'Failing',
  'nothing-watched': 'Nothing watched',
  'cant-read': 'Can’t read',
} satisfies Record<RepositoryFilter, string>;

export const watchedChecksViewPropsSchema = z.object({
  feed: z.custom<GithubFeed>(),
  chosen: z.custom<WatchedChecks>(),
  search: z.string().trim().toLowerCase().default(''),
  filter: z.enum(repositoryFilters).default('all'),
});

export type WatchedChecksViewProps = z.input<
  typeof watchedChecksViewPropsSchema
>;

/** The rules and the repositories Dash reads, as Settings shows them: the rules with their reach, and the repositories narrowed by what was typed and the filter picked. */
export class WatchedChecksView {
  private readonly branches: readonly GithubFeedDefaultBranch[];
  private readonly connections: readonly GithubFeedConnection[];
  private readonly sources: readonly RepositorySource[];
  private readonly chosen: WatchedChecks;
  private readonly search: string;
  private readonly filter: RepositoryFilter;
  private readonly customRepositories: ReadonlySet<string>;

  constructor(props: WatchedChecksViewProps) {
    const valid = watchedChecksViewPropsSchema.parse(props);
    this.branches = valid.feed.defaultBranches;
    this.connections = valid.feed.connections;
    this.sources = RepositorySources.of(valid.feed);
    this.chosen = valid.chosen;
    this.search = valid.search;
    this.filter = valid.filter;
    this.customRepositories = new Set(
      valid.chosen.overrides.map(({ repository }) => repository),
    );
  }

  get rules(): RuleRow[] {
    return this.chosen.rules.map(({ id, repository, pattern }) => ({
      id,
      repositories: WatchPattern.repositories(repository),
      pattern,
      meaning: WatchPattern.meaning(pattern),
      reach: WatchedChecksView.reachOf({
        count: this.branches.filter(
          (branch) =>
            WatchPattern.coversRepository({
              pattern: repository,
              repository: branch.repository.fullName,
            }) &&
            branch.checks.some(({ name }) =>
              WatchPattern.matches({ pattern, checkName: name }),
            ),
        ).length,
      }),
    }));
  }

  /** Every repository Dash read the default branch of or tried to, whatever is typed or picked. */
  get repositoryCount(): number {
    return this.sources.length;
  }

  /** How many accounts own the repositories. */
  get accountCount(): number {
    return new Set(this.rows.map((row) => row.owner)).size;
  }

  /** What each connection says about how far it reached, for the ones that fell short. */
  get notices(): ReachNotice[] {
    return this.connections.flatMap((connection) =>
      connection.defaultBranchNotice === null
        ? []
        : [
            {
              connection: RepositorySources.label(connection),
              text: connection.defaultBranchNotice,
            },
          ],
    );
  }

  get filters(): FilterOption[] {
    const rows = this.rows.filter((row) => this.matchesSearch(row));
    return repositoryFilters.map((filter) => ({
      filter,
      label: filterLabels[filter],
      count: rows.filter((row) => WatchedChecksView.passes({ filter, row }))
        .length,
    }));
  }

  /** The repositories that match the search and the filter, by name. */
  get repositories(): RepositoryRow[] {
    return this.rows.filter(
      (row) =>
        this.matchesSearch(row) &&
        WatchedChecksView.passes({ filter: this.filter, row }),
    );
  }

  private get rows(): RepositoryRow[] {
    return this.sources.map((source) => this.rowOf(source));
  }

  /** The repository as the edit dialog needs it, whether Dash read its checks or not. */
  editable(fullName: string): EditableRepository | undefined {
    const source = this.sources.find(
      (candidate) => candidate.fullName === fullName,
    );
    return source === undefined
      ? undefined
      : RepositorySources.editable(source);
  }

  private rowOf(source: RepositorySource): RepositoryRow {
    const { fullName } = source;
    const [owner = '', name = ''] = fullName.split('/');
    const unreadableReason = source.unreadable?.reason ?? null;
    const watchedState =
      unreadableReason === null
        ? (source.branch?.watchedState ?? 'none')
        : 'unreadable';
    const connectionIds =
      source.branch?.connectionIds ?? source.unreadable?.connectionIds ?? [];
    return {
      fullName,
      owner,
      name,
      watching: RepositorySources.watching(source),
      watchedState,
      stateLabel: stateLabels[watchedState],
      unreadableReason,
      custom: this.customRepositories.has(fullName),
      connections: this.connections
        .filter(({ id }) => connectionIds.includes(id))
        .map((connection) => RepositorySources.label(connection)),
    };
  }

  private matchesSearch(row: RepositoryRow): boolean {
    return row.fullName.toLowerCase().includes(this.search);
  }

  private static passes(props: {
    filter: RepositoryFilter;
    row: RepositoryRow;
  }): boolean {
    if (props.filter === 'custom') {
      return props.row.custom;
    }
    if (props.filter === 'failing') {
      return props.row.watchedState === 'failing';
    }
    if (props.filter === 'nothing-watched') {
      return props.row.watchedState === 'none';
    }
    if (props.filter === 'cant-read') {
      return props.row.watchedState === 'unreadable';
    }
    return true;
  }

  private static reachOf(props: { count: number }): string {
    return `matches in ${String(props.count)} ${props.count === 1 ? 'repo' : 'repos'}`;
  }
}
