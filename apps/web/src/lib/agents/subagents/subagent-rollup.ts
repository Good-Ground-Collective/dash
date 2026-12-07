import {
  type AgentStatus,
  agentStatuses,
  type Subagent,
} from '#lib/agents/agent-session-contracts.ts';
import { AgentWording } from '#lib/agents/agent-wording.ts';

/** Subagents counted by status under their parent session, so a hundred of them read as one line. */
export class SubagentRollup {
  /** “12 working, 3 done”, with stale ones nested in their status — “4 working (1 stale), 2 done” — and lost ones counted apart at the end: “1 working, 2 lost”. Empty when there are none. */
  static phrase(subagents: readonly Subagent[]): string {
    const lost = subagents.filter((subagent) => subagent.liveness === 'lost');
    const reachable = subagents.filter(
      (subagent) => subagent.liveness !== 'lost',
    );
    const parts = agentStatuses.map((status) =>
      SubagentRollup.statusText(
        status,
        reachable.filter((subagent) => subagent.status === status),
      ),
    );
    if (lost.length > 0) parts.push(`${lost.length} lost`);
    return parts.filter((text) => text !== '').join(', ');
  }

  /** Subagents still doing work and reachable: working status, any liveness but lost. Stale ones count since they are still working. */
  static working(subagents: readonly Subagent[]): number {
    return subagents.filter(
      (subagent) =>
        subagent.status === 'working' && subagent.liveness !== 'lost',
    ).length;
  }

  static total(subagents: readonly Subagent[]): string {
    const count = subagents.length;
    return `${count} subagent${count === 1 ? '' : 's'}`;
  }

  private static statusText(
    status: AgentStatus,
    inStatus: readonly Subagent[],
  ): string {
    if (inStatus.length === 0) return '';
    const stale = inStatus.filter(
      (subagent) => subagent.liveness === 'stale',
    ).length;
    const label = `${inStatus.length} ${AgentWording.statusLabel(status)}`;
    return stale > 0 ? `${label} (${stale} stale)` : label;
  }
}
