import type {
  AgentNeedsYouItem,
  NeedsYouItem,
} from '#lib/needs-you/needs-you-contracts.ts';

/** The words a Needs you row shows for an item. */
export class NeedsYouWording {
  static pill(item: NeedsYouItem): string {
    if (item.kind === 'orphaned_objective') return 'Objective';
    if (item.kind === 'stopped_responding') return 'Stopped responding';
    return item.question === null ? 'Needs input' : 'Question';
  }

  /** The question as the agent sent it, or what happened to a session that stopped responding. */
  static headline(item: NeedsYouItem): string {
    if (item.kind === 'orphaned_objective') {
      return `No longer in your trackers: ${item.objective.title ?? 'an objective'}`;
    }
    if (item.kind === 'stopped_responding') {
      return 'An agent stopped responding';
    }
    return item.question?.text ?? 'An agent is waiting for you';
  }

  /** The subagent that asked, or the session itself. */
  static agent(item: AgentNeedsYouItem): string {
    return item.agentId ?? 'Main session';
  }

  /** “claude-code on studio-mini”: the harness and the machine, else the bench, else the name it reports as. `null` until the item's session is known. */
  static where(item: NeedsYouItem): string | null {
    if (item.kind === 'orphaned_objective' || item.where === null) return null;
    const { harness, machine, benchId, reporterName } = item.where;
    return `${harness} on ${machine ?? benchId ?? reporterName}`;
  }

  /** Where the agent runs, until its session is known. */
  static place(where: string | null): string {
    return where ?? 'Unknown bench';
  }
}
