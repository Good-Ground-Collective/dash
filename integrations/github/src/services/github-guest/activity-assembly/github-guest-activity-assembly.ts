import type {
  ActivityIssue,
  ActivityPullRequest,
  ActivityRepository,
  ActivityRun,
  GuestActivity,
} from '@dash/integrations-core';

import type { GithubGuestCheck } from '#src/contracts/github-guest/github-guest-check-response.ts';
import type { GithubGuestSearch } from '#src/contracts/github-guest/github-guest-response.ts';
import type { DefaultBranchesRead } from '#src/services/github-guest/default-branches/github-guest-default-branches.ts';
import { GithubGuestCheckRecords } from '#src/services/github-guest/github-guest-check-records.ts';
import type { MergedPullRequestsRead } from '#src/services/github-guest/merged/github-guest-merged-pull-requests.ts';
import type { ReleasesRead } from '#src/services/github-guest/releases/github-guest-releases.ts';

/** A pull request of the person's with the repository it is in and what was read on its head. */
export interface PullRead {
  pullRequest: ActivityPullRequest;
  repository: ActivityRepository;
  runs: ActivityRun[];
  checks: GithubGuestCheck[];
}

/** What a guest read found before the releases, which are read in the repositories these touched. */
export interface GuestActivityFound {
  reviewPulls: readonly PullRead[];
  authoredPulls: readonly PullRead[];
  issues: { issues: ActivityIssue[]; repositories: ActivityRepository[] };
  branches: DefaultBranchesRead;
  merged: MergedPullRequestsRead;
}

/** Everything a guest read found, ready to be put together as one activity. */
export interface GuestActivityParts extends GuestActivityFound {
  viewerLogin: string;
  searches: Record<'review' | 'authored' | 'assigned', GithubGuestSearch>;
  releases: ReleasesRead;
}

/** Puts what a guest read found together as the activity an installation's read answers with. */
export class GithubGuestActivityAssembly {
  static assemble(parts: GuestActivityParts): GuestActivity {
    const { authoredPulls, branches, merged, releases, searches } = parts;
    return {
      viewerLogin: parts.viewerLogin,
      repositories: GithubGuestActivityAssembly.unique([
        ...GithubGuestActivityAssembly.touched(parts),
        ...merged.repositories,
        ...branches.repositories,
      ]),
      reviewRequests: parts.reviewPulls.map(({ pullRequest }) => pullRequest),
      authoredPullRequests: authoredPulls.map(({ pullRequest }) => pullRequest),
      mergedPullRequests: merged.pullRequests,
      releases: releases.releases,
      releaseReads: releases.releaseReads,
      failedRuns: [
        ...new Map(
          [...authoredPulls.flatMap((pull) => pull.runs), ...branches.runs].map(
            (run) => [run.externalId, run],
          ),
        ).values(),
      ],
      defaultBranches: branches.branches,
      checks: [
        ...authoredPulls.flatMap(({ pullRequest, checks }) =>
          GithubGuestCheckRecords.failingChecks({ pullRequest, checks }),
        ),
        ...branches.checks,
      ],
      assignedIssues: parts.issues.issues,
      defaultBranchNotice: branches.notice,
      truncated:
        Object.values(searches).some(
          ({ totalCount, items }) => totalCount > items.length,
        ) ||
        branches.truncated ||
        merged.truncated ||
        releases.truncated,
    };
  }

  /** The repositories worth reading releases for: the watched default branches first, then where the person's merges, pull requests and issues are. */
  static releaseCandidates(found: GuestActivityFound): ActivityRepository[] {
    return GithubGuestActivityAssembly.unique([
      ...found.branches.repositories,
      ...found.merged.repositories,
      ...GithubGuestActivityAssembly.touched(found),
    ]);
  }

  private static touched(found: GuestActivityFound): ActivityRepository[] {
    return [
      ...[...found.reviewPulls, ...found.authoredPulls].map(
        ({ repository }) => repository,
      ),
      ...found.issues.repositories,
    ];
  }

  /** One entry per repository; the last one wins, so a watched branch's read keeps its `unreadableReason`. */
  private static unique(
    repositories: readonly ActivityRepository[],
  ): ActivityRepository[] {
    return [
      ...new Map(
        repositories.map((repository) => [repository.externalId, repository]),
      ).values(),
    ];
  }
}
