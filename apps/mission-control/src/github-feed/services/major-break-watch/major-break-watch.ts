import { z } from 'zod';

import type { GithubRecords } from '#src/github-feed/contracts/github-records.ts';
import type {
  BrokenWorkflow,
  PassedWorkflow,
  WatchedWorkflow,
} from '#src/github-feed/contracts/major-break.ts';
import { majorBreakCutoffDays } from '#src/github-feed/definitions/major-break-idle/major-break-idle.ts';
import type { MajorBreakDecisionRepository } from '#src/github-feed/repositories/major-break-decisions/major-break-decision-repository.ts';
import type { WatchedChecksRepository } from '#src/github-feed/repositories/watched-checks/watched-checks-repository.ts';
import type { MajorBreakAttention } from '#src/github-feed/services/major-break-attention/major-break-attention.ts';
import { MajorBreakDecisions } from '#src/github-feed/services/major-break-watch/major-break-decisions.ts';
import { WatchedCheckPolicy } from '#src/github-feed/services/watched-checks/watched-check-policy.ts';

/** What one read of a connection found, for the person it was read for. */
export interface MajorBreakRead {
  userId: string;
  connectionId: string;
  /** The connection's workspace. */
  workspaceId: string;
  records: GithubRecords;
  passedWorkflows: readonly PassedWorkflow[];
}

/** Turns what a read found into the major breaks the person has open. */
export interface MajorBreakWatch {
  /** Raises each workflow the person watches whose latest run on its repository's default branch failed, and clears the ones that have passed since, that have had no failing run for 7 days and a day's margin, or that the person no longer watches or whose repository is archived or gone from the read. */
  settle(read: MajorBreakRead): Promise<void>;
}

const millisecondsPerDay = 86_400_000;

const ruleMajorBreakWatchPropsSchema = z.object({
  checks:
    z.custom<Pick<WatchedChecksRepository, 'rulesFor' | 'overridesFor'>>(),
  attention: z.custom<MajorBreakAttention>(),
  decisions: z
    .custom<Pick<MajorBreakDecisionRepository, 'record' | 'pruneExpired'>>()
    .describe(
      'Keeps what was decided about each failing default-branch workflow, for the page that explains Needs you.',
    ),
});

/**
 * Decides what a major break is from the person's watched-check rules: a failing run, on
 * the default branch, of a workflow a rule matches in that repository. The next passing run
 * of the workflow on that branch ends it, as does the person ceasing to watch the workflow
 * and the repository being archived or no longer in the read. A workflow with no run on the
 * newest commit, or one still running, ends nothing for the moment. A workflow with no
 * failing run for 7 days plus a one-day margin, as when it was renamed or removed, ends its
 * break too, since nothing is left to pass it. Once the breaks are settled, what was decided
 * about each failing workflow, raised or not and why, is kept for 7 days. Keeping it changes
 * nothing about what is opened or resolved, and a failure to keep it is logged with the rest
 * of the settle.
 */
export class RuleMajorBreakWatch implements MajorBreakWatch {
  private readonly checks: Pick<
    WatchedChecksRepository,
    'rulesFor' | 'overridesFor'
  >;
  private readonly attention: MajorBreakAttention;
  private readonly decisions: Pick<
    MajorBreakDecisionRepository,
    'record' | 'pruneExpired'
  >;

  constructor(props: z.input<typeof ruleMajorBreakWatchPropsSchema>) {
    const parsed = ruleMajorBreakWatchPropsSchema.parse(props);
    this.checks = parsed.checks;
    this.attention = parsed.attention;
    this.decisions = parsed.decisions;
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

    const failing = RuleMajorBreakWatch.latestFailing(read.records);
    const broken = failing.filter(watched);
    const passing = RuleMajorBreakWatch.passing(read);
    const readable = new Set(
      read.records.repositories
        .filter(({ archived }) => !archived)
        .map(({ fullName }) => fullName),
    );

    const now = new Date();
    const idleBefore = new Date(
      now.getTime() - majorBreakCutoffDays * millisecondsPerDay,
    );
    const isPassing = (workflow: WatchedWorkflow): boolean =>
      passing.has(RuleMajorBreakWatch.keyOf(workflow));
    const isReadable = (workflow: WatchedWorkflow): boolean =>
      readable.has(workflow.repository);

    await this.attention.replace({
      userId: read.userId,
      connectionId: read.connectionId,
      workspaceId: read.workspaceId,
      broken,
      isOver: (workflow) =>
        isPassing(workflow) || !watched(workflow) || !isReadable(workflow),
      idleBefore,
    });

    await this.decisions.record({
      workspaceId: read.workspaceId,
      userId: read.userId,
      connectionId: read.connectionId,
      decisions: MajorBreakDecisions.of({
        policy,
        failing,
        open: await this.attention.open({
          userId: read.userId,
          workspaceId: read.workspaceId,
          connectionId: read.connectionId,
        }),
        passing: isPassing,
        readable: isReadable,
        idleBefore,
      }),
      decidedAt: now,
    });
    await this.decisions.pruneExpired({
      userId: read.userId,
      decidedAt: now,
    });
  }

  /** The latest failing run of each workflow on its repository's default branch, watched or not. */
  private static latestFailing(records: GithubRecords): BrokenWorkflow[] {
    const repositories = new Map(
      records.repositories.map((repository) => [repository.nodeId, repository]),
    );
    const latest = new Map<string, BrokenWorkflow>();
    for (const run of records.workflowRuns) {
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
      if ((kept?.runNumber ?? 0) < broken.runNumber) {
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
