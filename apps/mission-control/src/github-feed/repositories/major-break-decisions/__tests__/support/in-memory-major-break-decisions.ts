import type {
  MajorBreakDecision,
  StoredMajorBreakDecision,
} from '#src/github-feed/contracts/major-break-decision/major-break-decision.ts';
import { majorBreakDecisionRetentionMilliseconds } from '#src/github-feed/definitions/major-break-decision-retention/major-break-decision-retention.ts';
import type { MajorBreakDecisionRepository } from '#src/github-feed/repositories/major-break-decisions/major-break-decision-repository.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** Major break decisions in memory, one per person, connection, workflow run and reason, as the database keeps them. */
export class InMemoryMajorBreakDecisions implements MajorBreakDecisionRepository {
  readonly kept = new Map<
    string,
    StoredMajorBreakDecision & { userId: string }
  >();
  /** Makes the next `record` reject, as a database failure would. */
  failing: Error | null = null;
  /** The workspace of each connection that isn't in the founding one. */
  readonly workspaces = new Map<string, string>();

  async record(props: {
    workspaceId: string;
    userId: string;
    connectionId: string;
    decisions: readonly MajorBreakDecision[];
    decidedAt: Date;
  }): Promise<void> {
    if (this.failing !== null) {
      throw this.failing;
    }
    for (const decision of props.decisions) {
      const key = [
        props.userId,
        props.connectionId,
        decision.repository,
        decision.workflow,
        decision.runNumber,
        decision.reason,
      ].join('\u0000');
      const earlier = this.kept.get(key);
      this.kept.set(key, {
        ...decision,
        rule: earlier?.rule ?? decision.rule,
        userId: props.userId,
        connectionId: props.connectionId,
        firstDecidedAt: earlier?.firstDecidedAt ?? props.decidedAt,
        decidedAt: props.decidedAt,
      });
    }
  }

  async pruneExpired(props: {
    userId: string;
    decidedAt: Date;
  }): Promise<void> {
    const cutoff =
      props.decidedAt.getTime() - majorBreakDecisionRetentionMilliseconds;
    for (const [key, decision] of this.kept) {
      if (
        decision.userId === props.userId &&
        decision.decidedAt.getTime() < cutoff
      ) {
        this.kept.delete(key);
      }
    }
  }

  async since(props: {
    userId: string;
    workspaceId: string;
    since: Date;
  }): Promise<StoredMajorBreakDecision[]> {
    return this.keptFor(props)
      .filter(
        (decision) =>
          decision.firstDecidedAt.getTime() >= props.since.getTime(),
      )
      .toSorted(
        (a, b) => b.firstDecidedAt.getTime() - a.firstDecidedAt.getTime(),
      )
      .slice(0, 200);
  }

  async firstDecidedAt(props: {
    userId: string;
    workspaceId: string;
  }): Promise<Date | null> {
    const times = this.keptFor(props).map((decision) =>
      decision.firstDecidedAt.getTime(),
    );
    return times.length === 0 ? null : new Date(Math.min(...times));
  }

  private keptFor(props: { userId: string; workspaceId: string }) {
    return [...this.kept.values()].filter(
      (decision) =>
        decision.userId === props.userId &&
        (this.workspaces.get(decision.connectionId) ?? foundingWorkspaceId) ===
          props.workspaceId,
    );
  }
}
