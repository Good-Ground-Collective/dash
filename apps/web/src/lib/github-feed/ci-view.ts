import { z } from 'zod';
import type {
  GithubFeed,
  GithubFeedDefaultBranch,
  GithubFeedMyPullRequest,
} from '#lib/api/github-feed-contracts.ts';
import {
  CiPanels,
  pullPanelPrefix,
  repoPanelPrefix,
  tilePanelPrefix,
} from '#lib/github-feed/ci-panels.ts';
import type {
  CiAttention,
  CiPanel,
  CiSquare,
  CiSquareState,
  CiTile,
} from '#lib/github-feed/ci-types.ts';
import { type FeedRow, FeedRows } from '#lib/github-feed/feed-rows.ts';

const zoneOrUtc = z
  .string()
  .refine((zone) => {
    try {
      new Intl.DateTimeFormat('en', { timeZone: zone });
      return true;
    } catch {
      return false;
    }
  })
  .catch('UTC');

export const ciViewPropsSchema = z.object({
  feed: z.custom<GithubFeed>(),
  connectionIds: z
    .array(z.string())
    .nullish()
    .transform((ids) => ids ?? null),
  timeZone: zoneOrUtc.default('UTC'),
  now: z.date().default(() => new Date()),
});

export type CiViewProps = z.input<typeof ciViewPropsSchema>;

const squareOrder: readonly CiSquareState[] = [
  'failing',
  'running',
  'passing',
  'unwatched',
];

const squareStates = {
  failing: 'failing',
  pending: 'running',
  passing: 'passing',
  none: 'unwatched',
} satisfies Record<GithubFeedDefaultBranch['watchedState'], CiSquareState>;

const squareWords = {
  failing: 'failing',
  running: 'running',
  passing: 'passing',
  unwatched: 'nothing watched',
} satisfies Record<CiSquareState, string>;

/** The CI tab as the viewer sees it: counts, one square per default branch, and the lists behind them. */
export class CiView {
  private readonly feed: GithubFeed;
  private readonly connectionIds: ReadonlySet<string> | null;
  private readonly branches: readonly GithubFeedDefaultBranch[];
  private readonly now: Date;
  private readonly dayKey: Intl.DateTimeFormat;
  private readonly panels: CiPanels;

  constructor(props: CiViewProps) {
    const valid = ciViewPropsSchema.parse(props);
    this.feed = valid.feed;
    this.connectionIds =
      valid.connectionIds === null ? null : new Set(valid.connectionIds);
    this.branches = valid.feed.defaultBranches.filter((branch) =>
      this.isReadInView(branch),
    );
    this.now = valid.now;
    this.dayKey = new Intl.DateTimeFormat('en-CA', {
      timeZone: valid.timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    this.panels = new CiPanels({
      branches: this.branches,
      failingPulls: this.failingPulls,
      now: valid.now,
    });
  }

  /** Watched failures on default branches plus your pull requests with failing checks. */
  get tabCount(): number {
    return (
      this.panels.checksWhere({ watched: true, state: 'failure' }).length +
      this.failingPulls.length
    );
  }

  get tiles(): CiTile[] {
    const watchedFailing = this.panels.checksWhere({
      watched: true,
      state: 'failure',
    });
    const failingBranches = new Set(
      watchedFailing.map(({ branch }) => branch.repository.fullName),
    );
    const open = this.openPulls.length;

    const tiles: Omit<CiTile, 'panel'>[] = [
      {
        key: 'watched',
        label: 'Watched checks failing',
        count: watchedFailing.length,
        detail: `on ${failingBranches.size} default ${failingBranches.size === 1 ? 'branch' : 'branches'}`,
        tone: watchedFailing.length > 0 ? 'bad' : 'neutral',
      },
      {
        key: 'pulls',
        label: 'Your PRs failing',
        count: this.failingPulls.length,
        detail: `of ${open} open`,
        tone: this.failingPulls.length > 0 ? 'bad' : 'neutral',
      },
      {
        key: 'running',
        label: 'Running',
        count: this.panels.checksWhere({ watched: true, state: 'pending' })
          .length,
        detail: 'watched, in progress',
        tone: 'neutral',
      },
      {
        key: 'unwatched',
        label: 'Not watched, failing',
        count: this.panels.checksWhere({ watched: false, state: 'failure' })
          .length,
        detail: 'hidden from the page',
        tone: 'neutral',
      },
    ];
    return tiles.map((tile) => ({
      ...tile,
      panel: `${tilePanelPrefix}${tile.key}`,
    }));
  }

  /** Failing first, then running, passing and unwatched, each by repository name. A square opens its repository's panel, or the failing check itself when it is the only watched failure. */
  get squares(): CiSquare[] {
    return this.branches
      .map((branch) => CiView.square(branch))
      .toSorted(
        (a, b) =>
          squareOrder.indexOf(a.state) - squareOrder.indexOf(b.state) ||
          a.repository.localeCompare(b.repository),
      );
  }

  /** Watched default-branch failures, then your pull requests with failing checks. A repository with one watched failure opens that check; with more, its panel, where each is reachable. */
  get needsLook(): CiAttention[] {
    const failures = this.panels.checksWhere({
      watched: true,
      state: 'failure',
    });
    const branches = this.branches.flatMap((branch) => {
      const matching = failures.filter((failure) => failure.branch === branch);
      const [first, ...others] = matching;
      if (first === undefined) return [];

      const line: CiAttention = {
        id: `${repoPanelPrefix}${branch.repository.fullName}`,
        title: `${branch.repository.fullName} · ${branch.branch}`,
        detail: matching.map(({ check }) => check.name).join(', '),
        panel: `${repoPanelPrefix}${branch.repository.fullName}`,
      };
      if (others.length === 0) line.failingCheck = CiPanels.failingCheck(first);
      return [line];
    });
    const pulls = this.failingPulls.map((pull) => ({
      id: `${pullPanelPrefix}${pull.id}`,
      title: `${pull.repository.fullName}#${pull.number}`,
      detail: CiPanels.pullFailureSummary(pull),
      panel: `${pullPanelPrefix}${pull.id}`,
    }));
    return [...branches, ...pulls];
  }

  /** Releases published on the viewer's current calendar day, newest first. */
  get releasesToday(): FeedRow[] {
    const today = this.dayKey.format(this.now);
    return this.feed.releases
      .filter(
        (release) =>
          this.inView(release.connectionId) &&
          this.dayKey.format(release.publishedAt) === today,
      )
      .toSorted((a, b) => b.publishedAt.getTime() - a.publishedAt.getTime())
      .map((release) => FeedRows.release(release));
  }

  private get openPulls(): GithubFeedMyPullRequest[] {
    return this.feed.myPullRequests.filter(
      (pull) => pull.state === 'open' && this.inView(pull.connectionId),
    );
  }

  private get failingPulls(): GithubFeedMyPullRequest[] {
    return this.openPulls.filter((pull) => pull.checks?.state === 'failure');
  }

  /** `null` when the feed no longer holds what the id names. */
  panel(id: string): CiPanel | null {
    return this.panels.panel(id);
  }

  private inView(connectionId: string): boolean {
    return this.connectionIds === null || this.connectionIds.has(connectionId);
  }

  private isReadInView(branch: GithubFeedDefaultBranch): boolean {
    return (
      this.connectionIds === null ||
      branch.connectionIds.some((id) => this.inView(id))
    );
  }

  private static square(branch: GithubFeedDefaultBranch): CiSquare {
    const state = squareStates[branch.watchedState];
    const named = branch.checks
      .filter(
        (check) =>
          check.watched &&
          ((state === 'failing' && check.state === 'failure') ||
            (state === 'running' && check.state === 'pending')),
      )
      .map((check) => check.name);
    const word = squareWords[state];
    const detail = named.length === 0 ? word : `${named.join(', ')} ${word}`;

    const square: CiSquare = {
      repository: branch.repository.fullName,
      state,
      name: `${branch.repository.fullName}: ${detail}`,
      panel: `${repoPanelPrefix}${branch.repository.fullName}`,
    };
    const failing = branch.checks.filter(
      (check) => check.watched && check.state === 'failure',
    );
    const [only] = failing;
    if (state === 'failing' && failing.length === 1 && only !== undefined)
      square.failingCheck = CiPanels.failingCheck({ branch, check: only });
    return square;
  }
}
