import { z } from 'zod';
import type {
  GithubFeedCheck,
  GithubFeedDefaultBranch,
  GithubFeedMyPullRequest,
} from '#lib/api/github-feed-contracts.ts';
import type { FeedBadge } from '#lib/github-feed/feed-rows.ts';
import {
  type CiPanel,
  type CiPanelGroup,
  type CiRow,
  type CiTileKey,
  type FailingCheck,
  ciTileKeys,
} from '#lib/github-feed/ci-types.ts';
import { CiWording } from '#lib/github-feed/ci-wording.ts';

export const tilePanelPrefix = 'tile:';
export const repoPanelPrefix = 'repo:';
export const pullPanelPrefix = 'pull:';

export const ciPanelsPropsSchema = z.object({
  branches: z.custom<readonly GithubFeedDefaultBranch[]>(),
  failingPulls: z.custom<readonly GithubFeedMyPullRequest[]>(),
  now: z.date(),
});

export type CiPanelsProps = z.input<typeof ciPanelsPropsSchema>;

const outcomeBadges = {
  failure: { label: 'Failing', tone: 'bad' },
  pending: { label: 'Running', tone: 'warn' },
  success: { label: 'Passing', tone: 'ok' },
  neutral: { label: 'Neutral', tone: 'neutral' },
  skipped: { label: 'Skipped', tone: 'neutral' },
} satisfies Record<GithubFeedCheck['state'], FeedBadge>;

const tileCopy = {
  watched: {
    title: 'Watched checks failing',
    meta: 'default branches · latest commit',
    empty: 'No watched check is failing.',
    note: 'A check that passes on re-run drops off at the next read.',
  },
  pulls: {
    title: 'Your PRs with failing checks',
    meta: 'latest push only',
    empty: 'None of your pull requests has a failing check.',
    note: 'One row per PR. Checks you ignore are still counted here.',
  },
  running: {
    title: 'Running now',
    meta: 'watched checks in progress',
    empty: 'No watched check is running.',
    note: 'Shown so a red square is not mistaken for a stale one.',
  },
  unwatched: {
    title: 'Failing, not watched',
    meta: 'hidden from the page',
    empty: 'Every failing check is one you watch.',
    note: 'Watch one from Settings → Watched checks if it starts to matter.',
  },
} satisfies Record<
  CiTileKey,
  Pick<CiPanel, 'title' | 'meta' | 'empty' | 'note'>
>;

/** Builds the slide-outs behind the CI tiles, the repo squares and the “Needs a look” lines. */
export class CiPanels {
  private readonly branches: readonly GithubFeedDefaultBranch[];
  private readonly failingPulls: readonly GithubFeedMyPullRequest[];
  private readonly now: Date;

  constructor(props: CiPanelsProps) {
    const valid = ciPanelsPropsSchema.parse(props);
    this.branches = valid.branches;
    this.failingPulls = valid.failingPulls;
    this.now = valid.now;
  }

  /** `null` when nothing in the feed matches the id any more. */
  panel(id: string): CiPanel | null {
    if (id.startsWith(tilePanelPrefix)) {
      return this.tile(id.slice(tilePanelPrefix.length));
    }
    if (id.startsWith(repoPanelPrefix)) {
      return this.repository(id.slice(repoPanelPrefix.length));
    }
    if (id.startsWith(pullPanelPrefix)) {
      return this.pull(id.slice(pullPanelPrefix.length));
    }
    return null;
  }

  checksWhere(props: {
    watched: boolean;
    state: GithubFeedCheck['state'];
  }): { branch: GithubFeedDefaultBranch; check: GithubFeedCheck }[] {
    return this.branches.flatMap((branch) =>
      branch.checks
        .filter(
          (check) =>
            check.watched === props.watched && check.state === props.state,
        )
        .map((check) => ({ branch, check })),
    );
  }

  private tile(name: string): CiPanel | null {
    const parsed = z.enum(ciTileKeys).safeParse(name);
    if (!parsed.success) return null;

    const key = parsed.data;
    const rows = this.tileRows(key);

    return {
      id: `${tilePanelPrefix}${key}`,
      ...tileCopy[key],
      groups: [{ heading: null, rows }],
    };
  }

  private tileRows(key: CiTileKey): CiRow[] {
    if (key === 'pulls') {
      return this.failingPulls.map((pull) => CiPanels.pullRow(pull));
    }
    if (key === 'watched')
      return this.checkRows({ watched: true, state: 'failure' });
    if (key === 'running')
      return this.checkRows({ watched: true, state: 'pending' });
    return this.checkRows({ watched: false, state: 'failure' });
  }

  private checkRows(props: {
    watched: boolean;
    state: GithubFeedCheck['state'];
  }): CiRow[] {
    return this.checksWhere(props).map((pair) => this.checkRow(pair));
  }

  private repository(fullName: string): CiPanel | null {
    const branch = this.branches.find(
      (entry) => entry.repository.fullName === fullName,
    );
    if (branch === undefined) return null;

    const watched = branch.checks.filter((check) => check.watched);
    const rest = branch.checks.filter((check) => !check.watched);
    const groups: CiPanelGroup[] = [
      { heading: 'Watched', checks: watched },
      { heading: 'Not watched', checks: rest },
    ]
      .filter((group) => group.checks.length > 0)
      .map((group) => ({
        heading: group.heading,
        rows: group.checks.map((check) => this.checkRow({ branch, check })),
      }));

    return {
      id: `${repoPanelPrefix}${fullName}`,
      title: fullName,
      meta: `${branch.branch} · ${CiWording.shortSha(branch.headSha)} · ${branch.checks.length} ${branch.checks.length === 1 ? 'check' : 'checks'} · ${watched.length} watched`,
      empty: 'The latest commit has no checks.',
      groups,
      note: CiPanels.repositoryNote({
        watched,
        truncated: branch.checksTruncated,
      }),
    };
  }

  private pull(id: string): CiPanel | null {
    const pull = this.failingPulls.find((entry) => entry.id === id);
    if (pull === undefined) return null;

    const rows: CiRow[] = [
      ...pull.failingChecks.map((check) => ({
        id: `${pull.id}/check/${check.name}`,
        title: check.name,
        context: `${pull.repository.fullName}#${pull.number}`,
        detail: null,
        href: check.url ?? `${pull.url}/checks`,
        badges: [{ label: 'Failing', tone: 'bad' } satisfies FeedBadge],
        failingCheck: {
          name: check.name,
          repository: pull.repository.fullName,
          branch: pull.headRef,
          headSha: pull.headSha,
          href: check.url ?? `${pull.url}/checks`,
          jobId: check.jobId,
          description: check.description,
        },
      })),
      {
        id: `${pull.id}/all-checks`,
        title: 'All checks on the pull request',
        context: `${pull.repository.fullName}#${pull.number}`,
        detail:
          pull.failingChecks.length === 0
            ? 'GitHub named none of the failing checks.'
            : null,
        href: `${pull.url}/checks`,
        badges: [],
      },
    ];

    return {
      id: `${pullPanelPrefix}${id}`,
      title: pull.title,
      meta: `${pull.repository.fullName}#${pull.number} · ${CiPanels.pullFailureSummary(pull)}`,
      empty: null,
      groups: [{ heading: null, rows }],
      note: 'Only the latest push counts.',
    };
  }

  private checkRow(props: {
    branch: GithubFeedDefaultBranch;
    check: GithubFeedCheck;
  }): CiRow {
    const { branch, check } = props;
    const row: CiRow = {
      id: `${branch.repository.fullName}/${check.name}`,
      title: check.name,
      context: `${branch.repository.fullName} · ${branch.branch}`,
      detail:
        check.state === 'failure'
          ? CiWording.failingFor({ since: check.failingSince, now: this.now })
          : null,
      href: CiPanels.checkHref({ check, branch }),
      badges: [outcomeBadges[check.state]],
    };
    if (check.state === 'failure')
      row.failingCheck = CiPanels.failingCheck({ branch, check });
    return row;
  }

  static failingCheck(props: {
    branch: GithubFeedDefaultBranch;
    check: GithubFeedCheck;
  }): FailingCheck {
    return {
      name: props.check.name,
      repository: props.branch.repository.fullName,
      branch: props.branch.branch,
      headSha: props.branch.headSha,
      href: CiPanels.checkHref(props),
      jobId: props.check.jobId,
      description: props.check.description,
    };
  }

  /** “2 of 9 failing”, or “2 failing” when the head's check total is unknown. */
  static pullFailureSummary(pull: GithubFeedMyPullRequest): string {
    const failing = Math.max(
      pull.checks?.failure ?? 0,
      pull.failingChecks.length,
    );
    return pull.checkCount > 0
      ? `${failing} of ${pull.checkCount} failing`
      : `${failing} failing`;
  }

  /** Where GitHub shows a check: its own page, else the commit's checks. */
  static checkHref(props: {
    check: GithubFeedCheck;
    branch: GithubFeedDefaultBranch;
  }): string {
    return (
      props.check.url ??
      `${props.branch.repository.url}/commit/${props.branch.headSha}/checks`
    );
  }

  private static pullRow(pull: GithubFeedMyPullRequest): CiRow {
    const names = pull.failingChecks.map((check) => check.name).join(', ');
    const summary = CiPanels.pullFailureSummary(pull);
    return {
      id: pull.id,
      title: pull.title,
      context: `${pull.repository.fullName}#${pull.number}`,
      detail: names === '' ? summary : `${names} · ${summary}`,
      href: `${pull.url}/checks`,
      badges: [],
    };
  }

  private static repositoryNote(props: {
    watched: readonly GithubFeedCheck[];
    truncated: boolean;
  }): string {
    const names = props.watched.map((check) => check.name).join(', ');
    const watching =
      names === ''
        ? 'Nothing is watched on this repository. Choose checks in Settings → Watched checks.'
        : `Watched: ${names}.`;
    return props.truncated
      ? `${watching} The commit has more checks than Dash could list.`
      : watching;
  }
}
