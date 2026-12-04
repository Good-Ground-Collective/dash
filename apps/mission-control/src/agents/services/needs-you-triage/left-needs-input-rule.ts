import type { AgentSessionState } from '#src/agents/contracts/agent-session.ts';
import { endingStatuses } from '#src/agents/definitions/agent-ending-status/agent-ending-status.ts';
import type {
  NeedsYouDecision,
  NeedsYouTriageRule,
} from '#src/agents/services/needs-you-triage/needs-you-triage-rule.ts';

/** A heartbeat that is no longer asking for input resolves that session or subagent's item, as answered unless the session itself has ended. */
export class LeftNeedsInputRule implements NeedsYouTriageRule {
  decide(state: AgentSessionState): NeedsYouDecision | null {
    if (state.status === 'question') {
      return null;
    }
    const ended =
      state.agentId === null && endingStatuses.includes(state.status);
    return {
      action: 'resolve',
      scope: 'row',
      reason: ended ? 'session_ended' : 'answered',
    };
  }
}
