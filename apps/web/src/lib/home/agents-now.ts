import type { AgentSession } from '#lib/agents/agent-session-contracts.ts';
import { AgentSessionActivity } from '#lib/agents/agent-session-activity.ts';
import { AgentWording } from '#lib/agents/agent-wording.ts';
import { RelativeTime } from '#lib/github-feed/relative-time.ts';

/** The sessions Home's Agents now shows. */
export interface AgentsNowList {
  sessions: AgentSession[];
  /** How many more sessions the Agents page has. */
  hidden: number;
}

/** Home's short list of current agent sessions: those that haven't ended, most recently reported first, capped so Home stays scannable. Lost and stale sessions stay, since they still need a look. */
export class AgentsNow {
  static readonly LIMIT = 5;

  static of(
    sessions: readonly AgentSession[],
    limit: number = AgentsNow.LIMIT,
  ): AgentsNowList {
    const recent = sessions
      .filter((session) => !AgentSessionActivity.hasEnded(session))
      .toSorted(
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

  /** What tells one session from another on the same bench: where it works and when it started, “agentic-standards · main · started 2 hours ago”. */
  static detail(props: { session: AgentSession; now: Date }): string {
    const { session, now } = props;
    const started = new Date(
      Math.min(
        ...AgentSessionActivity.all(session).map((activity) =>
          activity.startedAt.getTime(),
        ),
      ),
    );
    return [
      AgentWording.where(session.parent),
      `started ${RelativeTime.since(started, now)}`,
    ]
      .filter((part) => part !== null)
      .join(' · ');
  }
}
