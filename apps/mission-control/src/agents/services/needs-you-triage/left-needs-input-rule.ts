import type { AgentSessionState } from '#src/agents/contracts/agent-session.ts';
import { endingStatuses } from '#src/agents/definitions/agent-ending-status/agent-ending-status.ts';
import type {
  NeedsYouDecision,
  NeedsYouTriageRule,
} from '#src/agents/services/needs-you-triage/needs-you-triage-rule.ts';

/** A heartbeat that is no longer asking for input resolves that session or subagent's item as `answered`, unless a mailbox question linked to the item is still open: that item stays until its last question closes. When the session itself has ended its item resolves as `session_ended` whatever is asked. */
export class LeftNeedsInputRule implements NeedsYouTriageRule {
  decide(state: AgentSessionState): NeedsYouDecision | null {
    if (state.status === 'question') {
      return null;
    }
    const ended =
      state.agentId === null && endingStatuses.includes(state.status);
    if (ended) {
      return { action: 'resolve', scope: 'row', reason: 'session_ended' };
    }
    return { action: 'resolve', scope: 'unasked-row', reason: 'answered' };
  }
}
