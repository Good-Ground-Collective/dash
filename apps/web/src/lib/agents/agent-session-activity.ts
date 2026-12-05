import type {
  AgentActivity,
  AgentLiveness,
  AgentSession,
  AgentStatus,
} from '#lib/agents/agent-session-contracts.ts';
import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';

const endedStatuses: readonly AgentStatus[] = ['complete', 'failed', 'error'];

/** What a whole session is doing, read from its own state and its subagents'. */
export class AgentSessionActivity {
  /** Two reporters sending the same session id are two sessions. */
  static key(props: { reportedBy: string; sessionId: string }): string {
    return `${props.reportedBy}/${props.sessionId}`;
  }

  /** Everything the session and its subagents have reported. */
  static all(session: AgentSession): AgentActivity[] {
    return [session.parent ?? [], session.subagents].flat();
  }

  /** When anything in the session last reported, as Mission Control received it. */
  static lastReportedAt(session: AgentSession): Date {
    const times = AgentSessionActivity.all(session).map((activity) =>
      activity.updatedAt.getTime(),
    );
    return new Date(Math.max(0, ...times));
  }

  /** The session's own status. `null` while only its subagents have reported. */
  static status(session: AgentSession): AgentStatus | null {
    return session.parent?.status ?? null;
  }

  /** The session's own liveness, or the worst of its subagents' while it has not reported itself. */
  static liveness(session: AgentSession): AgentLiveness {
    if (session.parent !== null) return session.parent.liveness;
    const subagents = session.subagents.map((subagent) => subagent.liveness);
    if (subagents.includes('lost')) return 'lost';
    return subagents.includes('stale') ? 'stale' : 'live';
  }

  /** The session itself finished, failed or errored. */
  static hasEnded(session: AgentSession): boolean {
    const status = AgentSessionActivity.status(session);
    return status !== null && endedStatuses.includes(status);
  }

  static isActive(session: AgentSession): boolean {
    return (
      !AgentSessionActivity.hasEnded(session) &&
      AgentSessionActivity.liveness(session) === 'live'
    );
  }

  /** The session or one of its subagents asked a question; a blocked one does not need Seth. */
  static needsYou(session: AgentSession): boolean {
    return AgentSessionActivity.all(session).some(
      (activity) =>
        activity.question !== null || activity.status === 'question',
    );
  }

  /** Every open question a session or any of its subagents is waiting on, matched by reporter and session, in the order of `questions`. */
  static openQuestionsOf(
    session: AgentSession,
    questions: readonly OpenQuestion[],
  ): OpenQuestion[] {
    const key = AgentSessionActivity.key(session);
    return questions.filter(
      (question) => AgentSessionActivity.key(question.item) === key,
    );
  }

  /** The first open question a session or any of its subagents is waiting on. `null` when none is. */
  static waitingOn(
    session: AgentSession,
    questions: readonly OpenQuestion[],
  ): OpenQuestion | null {
    return AgentSessionActivity.openQuestionsOf(session, questions)[0] ?? null;
  }
}
