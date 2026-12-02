import { z } from 'zod';

import type { GithubRecords } from '#src/github-feed/contracts/github-records.ts';
import type {
  BrokenWorkflow,
  PassedWorkflow,
  WatchedWorkflow,
} from '#src/github-feed/contracts/major-break.ts';
import type { WatchedChecksRepository } from '#src/github-feed/repositories/watched-checks/watched-checks-repository.ts';
import type { MajorBreakAttention } from '#src/github-feed/services/major-break-attention/major-break-attention.ts';
import { WatchedCheckPolicy } from '#src/github-feed/services/watched-checks/watched-check-policy.ts';

/** What one read of a connection found, for the person it was read for. */
export interface MajorBreakRead {
  userId: string;
  connectionId: string;
  records: GithubRecords;
  passedWorkflows: readonly PassedWorkflow[];
}

/** Turns what a read found into the major breaks the person has open. */
export interface MajorBreakWatch {
  /** Raises each workflow the person watches whose latest run on its repository's default branch failed, and clears the ones that have passed since, that have had no failing run for 7 days and a day's margin, or that the person no longer watches or whose repository is archived or gone from the read. */
  settle(read: MajorBreakRead): Promise<void>;
}

/** How long a watched workflow can go without a failing run before its major break is closed. */
const idleDays = 7;

/** Slack on top of `idleDays`, so a still-broken workflow that runs weekly is not read as idle just before its next run lands (cron start delay, then the sync that reads it). Closing and reopening it would push a fresh notification each week. */
const idleMarginDays = 1;

const millisecondsPerDay = 86_400_000;

const ruleMajorBreakWatchPropsSchema = z.object({
  checks:
    z.custom<Pick<WatchedChecksRepository, 'rulesFor' | 'overridesFor'>>(),
  attention: z.custom<MajorBreakAttention>(),
});

/**
 * Decides what a major break is from the person's watched-check rules: a failing run, on
 * the default branch, of a workflow a rule matches in that repository. The next passing run
 * of the workflow on that branch ends it, as does the person ceasing to watch the workflow
 * and the repository being archived or no longer in the read. A workflow with no run on the
 * newest commit, or one still running, ends nothing for the moment. A workflow with no
 * failing run for 7 days plus a one-day margin, as when it was renamed or removed, ends its
 * break too, since nothing is left to pass it.
 */
export class RuleMajorBreakWatch implements MajorBreakWatch {
  private readonly checks: Pick<
    WatchedChecksRepository,
    'rulesFor' | 'overridesFor'
  >;
  private readonly attention: MajorBreakAttention;

  constructor(props: z.input<typeof ruleMajorBreakWatchPropsSchema>) {
    const parsed = ruleMajorBreakWatchPropsSchema.parse(props);
    this.checks = parsed.checks;
    this.attention = parsed.attention;
  }

  async settle(read: MajorBreakRead): Promise<void> {
    const [rules, overrides] = await Promise.all([
      this.checks.rulesFor({ userId: read.userId }),
      this.checks.overridesFor({ userId: read.userId }),
    ]);
    const policy = new WatchedCheckPolicy({ rules, overrides });
    const watched = (workflow: WatchedWorkflow): boolean =>
      policy.watchSource({
        repository: workflow.repository,
        checkName: workflow.workflow,
      }) !== null;

    const broken = RuleMajorBreakWatch.broken({
      records: read.records,
      watched,
    });
    const passing = RuleMajorBreakWatch.passing(read);
    const readable = new Set(
      read.records.repositories
        .filter(({ archived }) => !archived)
        .map(({ fullName }) => fullName),
    );

    await this.attention.replace({
      userId: read.userId,
      connectionId: read.connectionId,
      broken,
      isOver: (workflow) =>
        passing.has(RuleMajorBreakWatch.keyOf(workflow)) ||
        !watched(workflow) ||
        !readable.has(workflow.repository),
      idleBefore: new Date(
        Date.now() - (idleDays + idleMarginDays) * millisecondsPerDay,
      ),
    });
  }

  /** The latest failing run of each watched workflow on its repository's default branch. */
  private static broken(props: {
    records: GithubRecords;
    watched: (workflow: WatchedWorkflow) => boolean;
  }): BrokenWorkflow[] {
    const repositories = new Map(
      props.records.repositories.map((repository) => [
        repository.nodeId,
        repository,
      ]),
    );
    const latest = new Map<string, BrokenWorkflow>();
    for (const run of props.records.workflowRuns) {
      const repository = repositories.get(run.repositoryNodeId);
      if (
        repository === undefined ||
        run.pullRequestNodeId !== null ||
        run.branch !== repository.defaultBranch
      ) {
        continue;
      }

      const broken: BrokenWorkflow = {
        repository: repository.fullName,
        workflow: run.workflowName,
        branch: run.branch,
        runNumber: run.runNumber,
        runUrl: run.url,
        ranAt: new Date(run.updatedAt),
      };
      const kept = latest.get(RuleMajorBreakWatch.keyOf(broken));
      if (props.watched(broken) && (kept?.runNumber ?? 0) < broken.runNumber) {
        latest.set(RuleMajorBreakWatch.keyOf(broken), broken);
      }
    }
    return [...latest.values()];
  }

  private static passing(read: MajorBreakRead): Set<string> {
    const names = new Map(
      read.records.repositories.map((repository) => [
        repository.nodeId,
        repository.fullName,
      ]),
    );
    return new Set(
      read.passedWorkflows.flatMap(({ repositoryNodeId, workflowName }) => {
        const repository = names.get(repositoryNodeId);
        return repository === undefined
          ? []
          : [
              RuleMajorBreakWatch.keyOf({
                repository,
                workflow: workflowName,
              }),
            ];
      }),
    );
  }

  private static keyOf(workflow: WatchedWorkflow): string {
    return `${workflow.repository}\u0000${workflow.workflow}`;
  }
}
