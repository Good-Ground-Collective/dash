import { z } from 'zod';
import type { AgentSession } from '#lib/agents/agent-session-contracts.ts';
import { AgentBenchGroups } from '#lib/agents/agent-bench-groups.ts';
import { AgentSessionActivity } from '#lib/agents/agent-session-activity.ts';
import { AgentSessionDuration } from '#lib/home/agent-session-duration.ts';
import { AgentSessionLink } from '#lib/agents/agent-session-link.ts';
import type {
  FinishedSessionRow,
  SinceYesterdaySection,
} from '#lib/home/since-yesterday-group.ts';

const dayMs = 24 * 60 * 60 * 1000;

/** Home shows at most this many finished sessions, however many ended. */
export const maxFinishedSessionRows = 5;

export const finishedAgentSessionsPropsSchema = z.object({
  sessions: z.array(z.custom<AgentSession>()),
  now: z.date(),
});

export type FinishedAgentSessionsProps = z.input<
  typeof finishedAgentSessionsPropsSchema
>;

/** The agent sessions that completed in the last 24 hours. A session that failed, errored or went silent didn't finish, so it isn't counted. */
export class FinishedAgentSessions {
  private readonly sessions: AgentSession[];

  constructor(props: FinishedAgentSessionsProps) {
    const valid = finishedAgentSessionsPropsSchema.parse(props);
    const since = valid.now.getTime() - dayMs;
    this.sessions = valid.sessions.filter(
      (session) =>
        session.parent?.status === 'complete' &&
        session.parent.updatedAt.getTime() >= since,
    );
  }

  get count(): number {
    return this.sessions.length;
  }

  /** One section per bench, the most recently active first and “No bench” last, holding at most `maxFinishedSessionRows` sessions between them. */
  get sections(): SinceYesterdaySection[] {
    let room = maxFinishedSessionRows;
    const sections: SinceYesterdaySection[] = [];

    for (const bench of AgentBenchGroups.of(this.sessions)) {
      if (room === 0) break;
      const shown = bench.sessions.slice(0, room);
      room -= shown.length;
      sections.push({
        id: `agent-sessions:${bench.benchId ?? 'none'}`,
        title: bench.label,
        summary: `${String(bench.sessions.length)} finished`,
        rows: [],
        sessions: shown.map((session) => FinishedAgentSessions.row(session)),
      });
    }
    return sections;
  }

  private static row(session: AgentSession): FinishedSessionRow {
    const duration = AgentSessionDuration.of(session);
    return {
      id: AgentSessionActivity.key(session),
      session,
      href: AgentSessionLink.href(session),
      duration: duration === null ? null : AgentSessionDuration.label(duration),
    };
  }
}
