import { AgentSessionActivity } from '#lib/agents/agent-session-activity.ts';
import type { AgentSession } from '#lib/agents/agent-session-contracts.ts';
import type { SpriteState } from '#lib/sprites/sprite-state.ts';

/** How an agent's sprite shows its session. */
export class AgentSpriteState {
  /** A stale session still reads as working, since it may report again; only a lost session goes grey, and a lost subagent no longer counts as working. */
  static ofSession(session: AgentSession): SpriteState {
    if (AgentSessionActivity.liveness(session) === 'lost') return 'lost';
    if (AgentSessionActivity.needsYou(session)) return 'needs-you';

    const working = AgentSessionActivity.all(session).some(
      (activity) =>
        activity.status === 'working' && activity.liveness !== 'lost',
    );
    return working ? 'working' : 'idle';
  }
}
