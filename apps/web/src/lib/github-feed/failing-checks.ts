import type {
  GithubFeedCheck,
  GithubFeedDefaultBranch,
  GithubFeedMyPullRequest,
  GithubFeedPullRequest,
} from '#lib/api/github-feed-contracts.ts';
import { repoPanelPrefix } from '#lib/github-feed/ci-panel-ids.ts';
import type {
  FailingCheck,
  FailingCheckSet,
} from '#lib/github-feed/ci-types.ts';

/** Builds what the check modal opens: one failing check, or every failing check behind a pill or square. */
export class FailingChecks {
  /** A check on a default branch's latest commit. */
  static branchCheck(props: {
    branch: GithubFeedDefaultBranch;
    check: GithubFeedCheck;
  }): FailingCheck {
    return {
      name: props.check.name,
      repository: props.branch.repository.fullName,
      branch: props.branch.branch,
      headSha: props.branch.headSha,
      href: FailingChecks.checkHref(props),
      jobId: props.check.jobId,
      description: props.check.description,
    };
  }

  /** The checks a pull request's failing-checks pill opens. When GitHub named none, or the feed does not carry them for this kind of pull request, one stand-in check sends the viewer to the pull request's checks and says which. */
  static forPull(
    pull: GithubFeedPullRequest | GithubFeedMyPullRequest,
  ): FailingCheckSet {
    const carriesChecks = 'failingChecks' in pull;
    const named = carriesChecks ? pull.failingChecks : [];
    const headRef = 'headRef' in pull ? pull.headRef : '';
    const checks =
      named.length > 0
        ? named.map((check) =>
            FailingChecks.pullCheck({
              pull,
              headRef,
              check,
            }),
          )
        : [
            {
              name: 'Failing checks',
              repository: pull.repository.fullName,
              branch: headRef,
              headSha: pull.headSha,
              href: `${pull.url}/checks`,
              jobId: null,
              description: carriesChecks
                ? 'GitHub did not name the failing checks. Open the pull request’s checks to see them.'
                : 'The feed does not include per-check detail for this pull request. Open its checks on GitHub to see which are failing.',
            },
          ];
    return { checks, repoPanel: null };
  }

  /** Every watched failure on a default branch, with the repository's slide-out as the full list. */
  static forBranch(branch: GithubFeedDefaultBranch): FailingCheckSet {
    return {
      checks: branch.checks
        .filter((check) => check.watched && check.state === 'failure')
        .map((check) => FailingChecks.branchCheck({ branch, check })),
      repoPanel: `${repoPanelPrefix}${branch.repository.fullName}`,
    };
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

  /** A check on a pull request's head, opened from the branch the pull request is opened from. */
  private static pullCheck(props: {
    pull: GithubFeedPullRequest;
    headRef: string;
    check: {
      name: string;
      url?: string | null;
      jobId: number | null;
      description: string | null;
    };
  }): FailingCheck {
    const { pull, check } = props;
    return {
      name: check.name,
      repository: pull.repository.fullName,
      branch: props.headRef,
      headSha: pull.headSha,
      href: check.url ?? `${pull.url}/checks`,
      jobId: check.jobId,
      description: check.description,
    };
  }
}
