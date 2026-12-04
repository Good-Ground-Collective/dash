import type {
  ActivityCheck,
  ActivityDefaultBranch,
  ActivityPullRequest,
  ActivityRepository,
  ActivityRun,
  CheckState,
} from '@dash/integrations-core';
import type { z } from 'zod';

import type { GithubGuestCheck } from '#src/contracts/github-guest/github-guest-check-response.ts';
import type { githubGuestWorkflowRunsSchema } from '#src/contracts/github-guest/github-guest-response.ts';
import type { ConditionalRead } from '#src/services/github-guest/github-conditional-reads.ts';

type WorkflowRun = z.output<typeof githubGuestWorkflowRunsSchema>[number];

const failedRunConclusions: ReadonlyMap<string, ActivityRun['conclusion']> =
  new Map([
    ['failure', 'failure'],
    ['timed_out', 'timed_out'],
    ['startup_failure', 'startup_failure'],
  ]);

/** What a commit's checks and workflow runs say, as the activity records an installation's read produces. */
export class GithubGuestCheckRecords {
  /** Whether a head commit's checks are known. Unreadable when either read is refused, or when the check runs read is absent (404) but the statuses read is not, since the commit exists and the token is hidden from its check runs. Readable when the check runs are read and the statuses are read or absent, and when both are absent, which means the commit has none. */
  static readable(props: {
    runs: ConditionalRead<unknown>['outcome'];
    statuses: ConditionalRead<unknown>['outcome'];
  }): boolean {
    return props.runs === 'read'
      ? props.statuses !== 'refused'
      : props.runs === 'absent' && props.statuses === 'absent';
  }

  /** How the checks add up, or null when there are none. */
  static rollup(
    checks: readonly GithubGuestCheck[],
  ): ActivityPullRequest['checks'] {
    if (checks.length === 0) {
      return null;
    }
    const count = (state: GithubGuestCheck['state']) =>
      checks.filter((check) => check.state === state).length;
    const failure = count('failure');
    const pending = count('pending');
    const state: CheckState =
      failure > 0 ? 'failure' : pending > 0 ? 'pending' : 'success';
    return {
      state,
      success: checks.length - failure - pending,
      failure,
      pending,
    };
  }

  /** The failing checks on the pull request's head, which is what its author has to act on. A check's job is left unnamed, since reading a job's log needs the App. */
  static failingChecks(props: {
    pullRequest: ActivityPullRequest;
    checks: readonly GithubGuestCheck[];
  }): ActivityCheck[] {
    return props.checks
      .filter(({ state }) => state === 'failure')
      .map((check) => ({
        subjectKind: 'pull_request' as const,
        subjectId: props.pullRequest.externalId,
        headSha: props.pullRequest.headSha,
        ...check,
        workflowRunId: null,
        jobId: null,
      }));
  }

  /** Every check on a default branch's head, failing or not, so watch rules can name any of them. A check's job is left unnamed, since reading a job's log needs the App. */
  static defaultBranchChecks(props: {
    repository: ActivityRepository;
    headSha: string;
    checks: readonly GithubGuestCheck[];
  }): ActivityCheck[] {
    return props.checks.map((check) => ({
      subjectKind: 'default_branch' as const,
      subjectId: props.repository.externalId,
      headSha: props.headSha,
      ...check,
      workflowRunId: null,
      jobId: null,
    }));
  }

  /** How a default branch's head stands. A failing check, or a failing combined status, makes the head fail whatever else could not be read. Otherwise the state is null, never a pass, when its checks could not be read. */
  static defaultBranch(props: {
    repository: ActivityRepository;
    branch: string;
    headSha: string;
    checks: readonly GithubGuestCheck[];
    readable: boolean;
    checksTruncated: boolean;
    combinedStatusFailing: boolean;
    runs: readonly WorkflowRun[];
  }): ActivityDefaultBranch {
    const rolled = GithubGuestCheckRecords.rollup(props.checks)?.state ?? null;
    const failing = props.combinedStatusFailing || rolled === 'failure';
    return {
      repositoryId: props.repository.externalId,
      branch: props.branch,
      headSha: props.headSha,
      state: failing ? 'failure' : props.readable ? rolled : null,
      checksTruncated: props.checksTruncated,
      passedWorkflows: GithubGuestCheckRecords.passedWorkflows(props.runs),
    };
  }

  /** The latest run of each workflow, when it failed. */
  static failedRuns(props: {
    pullRequest: ActivityPullRequest;
    runs: readonly WorkflowRun[];
  }): ActivityRun[] {
    return GithubGuestCheckRecords.failures({
      runs: props.runs,
      repositoryId: props.pullRequest.repositoryId,
      pullRequestId: props.pullRequest.externalId,
    });
  }

  /** The latest run of each workflow on a default branch's head, when it failed. */
  static defaultBranchRuns(props: {
    repository: ActivityRepository;
    runs: readonly WorkflowRun[];
  }): ActivityRun[] {
    return GithubGuestCheckRecords.failures({
      runs: props.runs,
      repositoryId: props.repository.externalId,
      pullRequestId: null,
    });
  }

  /** The names of the workflows that passed: one whose latest run succeeded, and that no workflow of the same name has a failed or still running latest run beside. */
  private static passedWorkflows(runs: readonly WorkflowRun[]): string[] {
    const latest = [...GithubGuestCheckRecords.latestRuns(runs).values()];
    const unsettled = new Set(
      latest
        .filter(
          (run) =>
            run.conclusion === null || failedRunConclusions.has(run.conclusion),
        )
        .map((run) => run.workflowName),
    );
    return [
      ...new Set(
        latest
          .filter(
            (run) =>
              run.conclusion === 'success' && !unsettled.has(run.workflowName),
          )
          .map((run) => run.workflowName),
      ),
    ];
  }

  /** The latest run of each workflow, told apart by its id, since two workflows can share a name. A later run number wins, then a later attempt, then the later update. */
  private static latestRuns(
    runs: readonly WorkflowRun[],
  ): Map<number, WorkflowRun> {
    const latest = new Map<number, WorkflowRun>();
    for (const run of runs) {
      const kept = latest.get(run.workflowId);
      if (kept === undefined || GithubGuestCheckRecords.later(run, kept)) {
        latest.set(run.workflowId, run);
      }
    }
    return latest;
  }

  private static later(run: WorkflowRun, kept: WorkflowRun): boolean {
    if (run.runNumber !== kept.runNumber) {
      return run.runNumber > kept.runNumber;
    }
    if (run.runAttempt !== kept.runAttempt) {
      return run.runAttempt > kept.runAttempt;
    }
    return Date.parse(run.updatedAt) > Date.parse(kept.updatedAt);
  }

  private static failures(props: {
    runs: readonly WorkflowRun[];
    repositoryId: string;
    pullRequestId: string | null;
  }): ActivityRun[] {
    return [...GithubGuestCheckRecords.latestRuns(props.runs).values()].flatMap(
      (run) => {
        const conclusion = failedRunConclusions.get(run.conclusion ?? '');
        return conclusion === undefined
          ? []
          : [
              {
                provider: 'github' as const,
                externalId: run.nodeId,
                url: run.url,
                repositoryId: props.repositoryId,
                pullRequestId: props.pullRequestId,
                workflowName: run.workflowName,
                runNumber: run.runNumber,
                branch: run.branch,
                headSha: run.headSha,
                event: run.event,
                conclusion,
                updatedAt: run.updatedAt,
              },
            ];
      },
    );
  }
}
