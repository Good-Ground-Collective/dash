import type {
  ActivityCheck,
  ActivityDefaultBranch,
  ActivityIssue,
  ActivityPullRequest,
  ActivityRelease,
  ActivityReleaseRead,
  ActivityRepository,
  ActivityRun,
} from '@dash/integrations-core';

import { GithubAuthorKind } from '#src/contracts/github-author/github-author-kind.ts';
import { githubReleaseCount } from '#src/contracts/github-activity-queries.ts';
import type { GithubCheckContext } from '#src/contracts/github-check/github-check-response.ts';
import type {
  GithubDefaultBranchNode,
  GithubFailedSuite,
  GithubIssueNode,
  GithubPullRequestNode,
  GithubReleaseNode,
  GithubReleasesNode,
} from '#src/contracts/github-activity-response.ts';

type FailedSuite = NonNullable<GithubFailedSuite>;

/** A repository, the runs that failed on its default branch head, and how the head's checks stand. */
export interface DefaultBranchActivity {
  repository: ActivityRepository;
  runs: ActivityRun[];
  branch: ActivityDefaultBranch | null;
  checks: ActivityCheck[];
}

/** The releases a repository published, and how much of its history the read covered. */
export interface ReleasesActivity {
  releases: ActivityRelease[];
  releaseRead: ActivityReleaseRead;
}

/** GraphQL nodes read as provider-neutral activity records. */
export class GithubActivityRecords {
  static run(props: {
    suite: FailedSuite;
    repositoryId: string;
    pullRequestId: string | null;
    branch: string;
    headSha: string;
  }): ActivityRun {
    const { suite } = props;
    return {
      provider: 'github',
      externalId: suite.id,
      url: suite.url,
      repositoryId: props.repositoryId,
      pullRequestId: props.pullRequestId,
      workflowName: suite.workflow.name,
      runNumber: suite.runNumber,
      branch: props.branch,
      headSha: props.headSha,
      event: suite.event,
      conclusion: suite.conclusion,
      updatedAt: suite.updatedAt,
    };
  }

  static check(props: {
    context: GithubCheckContext;
    subjectKind: ActivityCheck['subjectKind'];
    subjectId: string;
    headSha: string;
  }): ActivityCheck {
    return {
      subjectKind: props.subjectKind,
      subjectId: props.subjectId,
      headSha: props.headSha,
      ...props.context,
    };
  }

  static pullRequest(node: GithubPullRequestNode): ActivityPullRequest {
    const commit = node.commits.nodes.at(-1)?.commit;
    return {
      provider: 'github',
      externalId: node.id,
      url: node.url,
      repositoryId: node.repository.externalId,
      number: node.number,
      title: node.title,
      author: node.author?.login ?? null,
      authorAvatarUrl: node.author?.avatarUrl ?? null,
      authorIsBot: GithubAuthorKind.isBot({
        login: node.author?.login,
        type: node.author?.__typename,
      }),
      state: node.state,
      draft: node.isDraft,
      mergeable: node.mergeable,
      mergeState: node.mergeStateStatus,
      reviewDecision: node.reviewDecision,
      headRef: node.headRefName,
      headSha: node.headRefOid,
      requestedReviewers: node.reviewRequests.nodes.flatMap(
        ({ requestedReviewer }) =>
          requestedReviewer === null ? [] : [requestedReviewer],
      ),
      checks: commit?.statusCheckRollup?.summary ?? null,
      checksUnreadable: false,
      size: {
        additions: node.additions,
        deletions: node.deletions,
        changedFiles: node.changedFiles,
      },
      latestReviews: node.latestReviews.nodes.flatMap((review) =>
        review.state === 'PENDING' || review.submittedAt === null
          ? []
          : [
              {
                login: review.author.login,
                bot: review.author.bot,
                state: review.state,
                commitSha: review.commit?.oid ?? null,
                submittedAt: review.submittedAt,
              },
            ],
      ),
      closingIssues: (node.closingIssuesReferences?.nodes ?? []).map(
        (issue) => ({
          repository: issue.repository.nameWithOwner,
          number: issue.number,
        }),
      ),
      mergedAt: node.mergedAt,
      createdAt: node.createdAt,
      updatedAt: node.updatedAt,
    };
  }

  /** Only the checks that are failing: what a pull request's author has to act on. */
  static pullRequestFailingChecks(
    node: GithubPullRequestNode,
  ): ActivityCheck[] {
    const contexts =
      node.commits.nodes.at(-1)?.commit.statusCheckRollup?.contexts ?? [];
    return contexts
      .filter(({ state }) => state === 'failure')
      .map((context) =>
        GithubActivityRecords.check({
          context,
          subjectKind: 'pull_request',
          subjectId: node.id,
          headSha: node.headRefOid,
        }),
      );
  }

  static pullRequestRuns(node: GithubPullRequestNode): ActivityRun[] {
    const suites = node.commits.nodes.at(-1)?.commit.checkSuites.nodes ?? [];
    return suites.flatMap((suite) =>
      suite === null
        ? []
        : [
            GithubActivityRecords.run({
              suite,
              repositoryId: node.repository.externalId,
              pullRequestId: node.id,
              branch: node.headRefName,
              headSha: node.headRefOid,
            }),
          ],
    );
  }

  static issue(node: GithubIssueNode): ActivityIssue {
    return {
      provider: 'github',
      externalId: node.id,
      url: node.url,
      repositoryId: node.repository.externalId,
      number: node.number,
      title: node.title,
      author: node.author?.login ?? null,
      authorAvatarUrl: node.author?.avatarUrl ?? null,
      assignees: node.assignees.nodes.map(({ login }) => login),
      updatedAt: node.updatedAt,
    };
  }

  /** `null` for a draft, which GitHub has not published. */
  static release(props: {
    node: GithubReleaseNode;
    repositoryId: string;
  }): ActivityRelease | null {
    const { node } = props;
    if (node.isDraft || node.publishedAt === null) {
      return null;
    }
    return {
      provider: 'github',
      externalId: node.id,
      url: node.url,
      repositoryId: props.repositoryId,
      tagName: node.tagName,
      name: node.name,
      author: node.author?.login ?? null,
      authorAvatarUrl: node.author?.avatarUrl ?? null,
      prerelease: node.isPrerelease,
      createdAt: node.createdAt,
      publishedAt: node.publishedAt,
    };
  }

  static releases(node: NonNullable<GithubReleasesNode>): ReleasesActivity {
    const releases = node.releases.nodes.flatMap((release) => {
      const read = GithubActivityRecords.release({
        node: release,
        repositoryId: node.id,
      });
      return read === null ? [] : [read];
    });
    return {
      releases,
      releaseRead: {
        repositoryId: node.id,
        exhaustive: node.releases.nodes.length < githubReleaseCount,
        returnedIds: node.releases.nodes.map(({ id }) => id),
        oldestCreatedAt:
          node.releases.nodes
            .map(({ createdAt }) => createdAt)
            .toSorted(
              (left, right) => Date.parse(left) - Date.parse(right),
            )[0] ?? null,
      },
    };
  }

  static defaultBranch(
    node: NonNullable<GithubDefaultBranchNode>,
  ): DefaultBranchActivity {
    const branch = node.defaultBranchRef;
    const repository: ActivityRepository = {
      provider: 'github',
      externalId: node.id,
      url: node.url,
      fullName: node.nameWithOwner,
      defaultBranch: branch?.name ?? null,
      archived: node.isArchived,
    };
    const headSha = branch?.target?.oid;
    if (branch === null || headSha === undefined) {
      return { repository, runs: [], branch: null, checks: [] };
    }

    const rollup = branch.target?.statusCheckRollup ?? null;

    const suites = branch.target?.checkSuites?.nodes ?? [];
    return {
      repository,
      branch: {
        repositoryId: node.id,
        branch: branch.name,
        headSha,
        state: rollup?.state ?? null,
        checksTruncated: rollup?.truncated ?? false,
        passedWorkflows: [
          ...new Set(suites.flatMap((suite) => suite.passedWorkflow ?? [])),
        ],
      },
      checks: (rollup?.contexts ?? []).map((context) =>
        GithubActivityRecords.check({
          context,
          subjectKind: 'default_branch',
          subjectId: node.id,
          headSha,
        }),
      ),
      runs: suites.flatMap(({ failed }) =>
        failed === null
          ? []
          : [
              GithubActivityRecords.run({
                suite: failed,
                repositoryId: node.id,
                pullRequestId: null,
                branch: branch.name,
                headSha,
              }),
            ],
      ),
    };
  }
}
