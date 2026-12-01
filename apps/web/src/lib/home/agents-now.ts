import type { AgentSession } from '#lib/agents/agent-session-contracts.ts';
import { AgentSessionActivity } from '#lib/agents/agent-session-activity.ts';

/** The sessions Home's Agents now shows. */
export interface AgentsNowList {
  sessions: AgentSession[];
  /** How many more sessions the Agents page has. */
  hidden: number;
}

/** Home's short list of agent sessions: the ones that reported most recently, capped so Home stays scannable. */
export class AgentsNow {
  static readonly LIMIT = 5;

  static of(
    sessions: readonly AgentSession[],
    limit: number = AgentsNow.LIMIT,
  ): AgentsNowList {
    const recent = sessions.toSorted(
      (left, right) =>
        AgentSessionActivity.lastReportedAt(right).getTime() -
          AgentSessionActivity.lastReportedAt(left).getTime() ||
        AgentSessionActivity.key(left).localeCompare(
          AgentSessionActivity.key(right),
        ),
    );
    return {
      sessions: recent.slice(0, limit),
      hidden: Math.max(0, recent.length - limit),
    };
  }
}
