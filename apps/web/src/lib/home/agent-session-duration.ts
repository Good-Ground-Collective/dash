import type { AgentSession } from '#lib/agents/agent-session-contracts.ts';

const minuteMs = 60 * 1000;
const hourMs = 60 * minuteMs;

/** How long a session ran, in the words a row shows. */
export class AgentSessionDuration {
  /** From the session's first heartbeat to its last, or `null` while only its subagents have reported. */
  static of(session: AgentSession): number | null {
    if (session.parent === null) return null;
    const { startedAt, updatedAt } = session.parent;
    return Math.max(0, updatedAt.getTime() - startedAt.getTime());
  }

  /** “under a minute”, “12 min”, “2 h” or “1 h 5 min”. */
  static label(milliseconds: number): string {
    const hours = Math.floor(milliseconds / hourMs);
    const minutes = Math.floor((milliseconds % hourMs) / minuteMs);
    if (hours === 0 && minutes === 0) return 'under a minute';
    if (hours === 0) return `${String(minutes)} min`;
    return minutes === 0
      ? `${String(hours)} h`
      : `${String(hours)} h ${String(minutes)} min`;
  }
}
