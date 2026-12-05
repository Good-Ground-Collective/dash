import type { AgentHeartbeatQuestion } from '#src/agents/contracts/agent-heartbeat.ts';
import type { AgentSessionState } from '#src/agents/contracts/agent-session.ts';
import type { NeedsYouResolvedReason } from '#src/agents/definitions/needs-you-resolved-reason/needs-you-resolved-reason.ts';

/** What a rule wants done to Needs you for the session state it was shown. A resolve says why, which the item keeps. The scope `unasked-row` is `row` for an item that no open agent question is linked to: an item still asking one is left open. */
export type NeedsYouDecision =
  | { action: 'open'; question: AgentHeartbeatQuestion | null }
  | {
      action: 'resolve';
      scope: 'row' | 'unasked-row' | 'session' | 'stopped';
      reason: NeedsYouResolvedReason;
    };

export interface NeedsYouTriageRule {
  /** Looks at the state a heartbeat just moved forward, and answers what to open or resolve, or `null` to leave Needs you alone. Rules are plain code: no model decides. */
  decide(state: AgentSessionState): NeedsYouDecision | null;
}
