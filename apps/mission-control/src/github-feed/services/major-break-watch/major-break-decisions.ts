import type { MajorBreakDecision } from '#src/github-feed/contracts/major-break-decision/major-break-decision.ts';
import type {
  BrokenWorkflow,
  OpenMajorBreak,
  WatchedWorkflow,
} from '#src/github-feed/contracts/major-break.ts';
import type { WatchedCheckPolicy } from '#src/github-feed/services/watched-checks/watched-check-policy.ts';

/** What one read showed of a connection's default-branch workflows, as Dash weighed it for one person. */
export interface MajorBreakReading {
  policy: WatchedCheckPolicy;
  /** The latest failing run of every workflow the read showed failing on a default branch, watched or not. */
  failing: readonly BrokenWorkflow[];
  /** The person's open major breaks for the connection once the read was settled. */
  open: readonly OpenMajorBreak[];
  /** Whether the read shows a passing run of the workflow. */
  passing: (workflow: WatchedWorkflow) => boolean;
  /** Whether the workflow's repository is in the read and not archived. */
  readable: (workflow: WatchedWorkflow) => boolean;
  /** A failing run last changed before this moment is too old to open a break. */
  idleBefore: Date;
}

/** What Dash decided about each failing default-branch workflow of a read, and why. */
export class MajorBreakDecisions {
  /**
   * One decision for each workflow the read showed failing: raised when a rule or the repository's own word watches it and its run is recent enough, else not raised because no rule covers it, the repository ignores it, the run is too old or the workflow's break is already open from an earlier run. Each open break that is watched and has neither a failing nor a passing run in the read gets a `not_raised` decision of `in_progress`, since nothing was decided but to leave it as it is.
   */
  static of(reading: MajorBreakReading): MajorBreakDecision[] {
    const failing = reading.failing.map((workflow) =>
      MajorBreakDecisions.decide({ ...reading, workflow }),
    );
    const failingKeys = new Set(
      reading.failing.map((workflow) => MajorBreakDecisions.keyOf(workflow)),
    );
    const unfinished = reading.open
      .filter(
        (workflow) =>
          !failingKeys.has(MajorBreakDecisions.keyOf(workflow)) &&
          !reading.passing(workflow) &&
          reading.readable(workflow) &&
          reading.policy.verdict({
            repository: workflow.repository,
            checkName: workflow.workflow,
          }).watched,
      )
      .map((workflow): MajorBreakDecision => ({
        ...workflow,
        ranAt: null,
        outcome: 'not_raised',
        reason: 'in_progress',
        rule: null,
      }));
    return [...failing, ...unfinished];
  }

  private static decide(
    props: MajorBreakReading & { workflow: BrokenWorkflow },
  ): MajorBreakDecision {
    const { workflow } = props;
    const verdict = props.policy.verdict({
      repository: workflow.repository,
      checkName: workflow.workflow,
    });
    const run = { ...workflow, rule: null };

    if (!verdict.watched) {
      return { ...run, outcome: 'not_raised', reason: verdict.because };
    }
    if (workflow.ranAt < props.idleBefore) {
      return { ...run, outcome: 'not_raised', reason: 'too_old' };
    }
    const earlier = props.open.find(
      (open) =>
        MajorBreakDecisions.keyOf(open) === MajorBreakDecisions.keyOf(workflow),
    );
    if (earlier !== undefined && earlier.runNumber !== workflow.runNumber) {
      return { ...run, outcome: 'not_raised', reason: 'already_open' };
    }
    if (verdict.source === 'repo') {
      return { ...run, outcome: 'raised', reason: 'repository_watch' };
    }
    return {
      ...run,
      outcome: 'raised',
      reason: 'rule',
      rule: verdict.rule,
    };
  }

  private static keyOf(workflow: WatchedWorkflow): string {
    return `${workflow.repository}\u0000${workflow.workflow}`;
  }
}
