import {
  type AgentSessionState,
  type AgentSessionUsageTotals,
  agentSessionStateSchema,
  agentSessionUsageTotalsSchema,
} from '#lib/agents/agent-session-contracts.ts';
import type { LiveEventDefinition } from '#lib/live/live-event-stream.ts';

/** The agent session events on Mission Control's `/events`. */
export class AgentSessionLiveEvents {
  static readonly UPDATED: LiveEventDefinition<AgentSessionState> = {
    name: 'agent.session.updated',
    schema: agentSessionStateSchema,
  };

  /** A session's usage totals, whole-session and so replacing what was held. */
  static readonly USAGE_UPDATED: LiveEventDefinition<AgentSessionUsageTotals> =
    {
      name: 'agent.session.usage.updated',
      schema: agentSessionUsageTotalsSchema,
    };
}
