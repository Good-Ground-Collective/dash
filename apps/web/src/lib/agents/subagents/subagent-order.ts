import type { Subagent } from '#lib/agents/agent-session-contracts.ts';

/** The order a session lists its subagents in: oldest first, so the newest work sits at the bottom next to the session's current status. */
export class SubagentOrder {
  /** Every subagent, ordered by when its first heartbeat arrived; ones that started together are ordered by id so the list never shuffles. */
  static oldestFirst(subagents: readonly Subagent[]): Subagent[] {
    return [...subagents].sort(
      (a, b) =>
        a.startedAt.getTime() - b.startedAt.getTime() ||
        SubagentOrder.compareIds(a.agentId, b.agentId),
    );
  }

  private static compareIds(a: string, b: string): number {
    if (a < b) return -1;
    return a > b ? 1 : 0;
  }
}
