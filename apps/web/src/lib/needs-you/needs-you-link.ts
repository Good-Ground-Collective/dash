import { AgentSessionLink } from '#lib/agents/agent-session-link.ts';
import type { NeedsYouItem } from '#lib/needs-you/needs-you-contracts.ts';

/** Where a Needs you row sends the person: an agent's session, or an orphaned objective on the objectives panel. */
export class NeedsYouLink {
  static href(item: NeedsYouItem): string {
    if (item.kind === 'orphaned_objective') {
      return `/#orphan-${encodeURIComponent(item.objective.nodeId)}`;
    }
    return AgentSessionLink.href(item);
  }

  static label(item: NeedsYouItem): string {
    return item.kind === 'orphaned_objective'
      ? 'Go to objective'
      : 'Go to session';
  }
}
