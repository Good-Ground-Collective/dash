import type {
  ActivityCheck,
  ActivityPullRequest,
  ActivityRun,
  CheckState,
} from '@dash/integrations-core';
import type { z } from 'zod';

import type {
  GithubGuestCheck,
  githubGuestWorkflowRunsSchema,
} from '#src/contracts/github-guest/github-guest-response.ts';

import type { ConditionalRead } from '#src/services/github-guest/github-conditional-reads.ts';

type WorkflowRun = z.output<typeof githubGuestWorkflowRunsSchema>[number];

const failedRunConclusions: ReadonlyMap<string, ActivityRun['conclusion']> =
  new Map([
    ['failure', 'failure'],
    ['timed_out', 'timed_out'],
    ['startup_failure', 'startup_failure'],
  ]);

/** What a pull request's checks and workflow runs say, as the activity records an installation's read produces. */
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

  /** The latest run of each workflow, when it failed. */
  static failedRuns(props: {
    pullRequest: ActivityPullRequest;
    runs: readonly WorkflowRun[];
  }): ActivityRun[] {
    const latest = new Map<string, WorkflowRun>();
    for (const run of props.runs) {
      const kept = latest.get(run.workflowName);
      if (kept === undefined || run.runNumber > kept.runNumber) {
        latest.set(run.workflowName, run);
      }
    }
    return [...latest.values()].flatMap((run) => {
      const conclusion = failedRunConclusions.get(run.conclusion ?? '');
      return conclusion === undefined
        ? []
        : [
            {
              provider: 'github' as const,
              externalId: run.nodeId,
              url: run.url,
              repositoryId: props.pullRequest.repositoryId,
              pullRequestId: props.pullRequest.externalId,
              workflowName: run.workflowName,
              runNumber: run.runNumber,
              branch: run.branch,
              headSha: run.headSha,
              event: run.event,
              conclusion,
              updatedAt: run.updatedAt,
            },
          ];
    });
  }
}
