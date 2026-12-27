import type { AgentSessionUsageTotals } from '#src/agents/contracts/agent-session-usage.ts';
import type {
  AgentActivity,
  AgentSession,
  AgentSessionState,
} from '#src/agents/contracts/agent-session.ts';

/**
 * Rolls subagent rows up under the session they share, most recently updated session first,
 * then by session id and reporter. A session is its `(reportedBy, sessionId)`, and takes its
 * reporter name, bench and harness from its own row, or from its first subagent until that
 * row arrives.
 */
export class AgentSessionRollup {
  static sessions(states: readonly AgentSessionState[]): AgentSession[] {
    const sessions = new Map<string, AgentSession>();
    for (const state of states) {
      const key = `${state.reportedBy}/${state.sessionId}`;
      const session = sessions.get(key) ?? {
        ...AgentSessionRollup.identity(state),
        parent: null,
        subagents: [],
        usage: null,
      };

      if (state.agentId === null) {
        Object.assign(session, AgentSessionRollup.identity(state), {
          parent: AgentSessionRollup.activity(state),
        });
      } else {
        session.subagents.push({
          agentId: state.agentId,
          ...AgentSessionRollup.activity(state),
        });
      }
      sessions.set(key, session);
    }

    return [...sessions.values()].toSorted(
      (left, right) =>
        AgentSessionRollup.lastUpdatedAt(right) -
          AgentSessionRollup.lastUpdatedAt(left) ||
        left.sessionId.localeCompare(right.sessionId) ||
        left.reportedBy.localeCompare(right.reportedBy),
    );
  }

  /** Puts each session's totals on it, matched by `(reportedBy, sessionId)`. A session with none keeps `usage` null. */
  static withUsage(props: {
    sessions: readonly AgentSession[];
    totals: readonly AgentSessionUsageTotals[];
  }): AgentSession[] {
    const usages = new Map(
      props.totals.map((entry) => [
        `${entry.reportedBy}/${entry.sessionId}`,
        entry.usage,
      ]),
    );
    return props.sessions.map((session) => ({
      ...session,
      usage: usages.get(`${session.reportedBy}/${session.sessionId}`) ?? null,
    }));
  }

  /** The most recent `updatedAt` among the session's own row and its subagents, in epoch milliseconds. */
  static lastUpdatedAt(session: AgentSession): number {
    const activities = [session.parent ?? [], session.subagents].flat();
    return Math.max(
      ...activities.map((activity) => Date.parse(activity.updatedAt)),
    );
  }

  private static identity(
    state: AgentSessionState,
  ): Pick<
    AgentSession,
    'reportedBy' | 'sessionId' | 'reporterName' | 'benchId' | 'harness' | 'hue'
  > {
    return {
      reportedBy: state.reportedBy,
      sessionId: state.sessionId,
      reporterName: state.reporterName,
      benchId: state.benchId,
      harness: state.harness,
      hue: state.hue,
    };
  }

  private static activity(state: AgentSessionState): AgentActivity {
    return {
      status: state.status,
      liveness: state.liveness,
      livenessChangedAt: state.livenessChangedAt,
      summary: state.summary,
      shortSummary: state.shortSummary,
      question: state.question,
      error: state.error,
      taskId: state.taskId,
      workspace: state.workspace,
      machine: state.machine,
      agent: state.agent,
      highestSeq: state.highestSeq,
      startedAt: state.startedAt,
      reportedAt: state.reportedAt,
      updatedAt: state.updatedAt,
    };
  }
}
