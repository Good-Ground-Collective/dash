import type {
  AgentHeartbeatRecord,
  StoredAgentHeartbeat,
} from '#src/agents/contracts/agent-heartbeat.ts';
import type { AgentSessionPlugin } from '#src/agents/contracts/agent-session-plugin.ts';
import type { AgentSessionState } from '#src/agents/contracts/agent-session.ts';
import type {
  AgentHeartbeatRepository,
  RecordedAgentHeartbeat,
} from '#src/agents/repositories/agent-heartbeats/agent-heartbeat-repository.ts';
import { InMemorySessionPlugins } from '#src/agents/__tests__/support/session-plugins/in-memory-session-plugins.ts';
import { inMemoryExecutor } from '#src/platform/__tests__/support/in-memory-executor.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';
import type {
  AgentSessionRepository,
  SilenceCutoffs,
} from '#src/agents/repositories/agent-sessions/agent-session-repository.ts';

/** Other in-memory state that a failed `record` puts back as the Drizzle transaction would. */
export interface InMemoryRollbackParticipant {
  /** Captures the current state and answers a function that restores it. */
  snapshot(): () => void;
}

/** Heartbeats and session state in memory, deduplicating and advancing per reporting principal as the Drizzle repositories do. */
export class InMemoryAgentRecords
  implements AgentHeartbeatRepository, AgentSessionRepository
{
  readonly heartbeats: StoredAgentHeartbeat[] = [];
  private readonly reporters = new Map<string, string>();
  private readonly states = new Map<string, AgentSessionState>();

  private readonly plugins = new InMemorySessionPlugins();
  private readonly participants: InMemoryRollbackParticipant[] = [this.plugins];

  /** Has `participant` restored when `record` fails. */
  enlist(participant: InMemoryRollbackParticipant): void {
    this.participants.push(participant);
  }

  /** The status of a session's own row, or `null` when it has none. */
  parentStatus(props: {
    reportedBy: string;
    sessionId: string;
  }): string | null {
    return (
      this.states.get(`${props.reportedBy}/${props.sessionId}/`)?.status ?? null
    );
  }

  /** The status of a subagent's own row, or `null` when it has none. */
  subagentStatus(props: {
    reportedBy: string;
    sessionId: string;
    agentId: string;
  }): string | null {
    return (
      this.states.get(`${props.reportedBy}/${props.sessionId}/${props.agentId}`)
        ?.status ?? null
    );
  }

  /** Every row of a session, its own and its subagents'. */
  sessionStates(props: {
    reportedBy: string;
    sessionId: string;
  }): AgentSessionState[] {
    return [...this.states.values()].filter(
      (state) =>
        state.reportedBy === props.reportedBy &&
        state.sessionId === props.sessionId,
    );
  }

  async record(
    record: AgentHeartbeatRecord,
    whenAdvanced?: (advanced: {
      state: AgentSessionState;
      transaction: DatabaseExecutor;
    }) => Promise<void>,
  ): Promise<RecordedAgentHeartbeat> {
    const restores = this.participants.map((entry) => entry.snapshot());
    const before = {
      heartbeats: [...this.heartbeats],
      reporters: new Map(this.reporters),
      states: new Map(this.states),
    };
    try {
      return await this.store(record, whenAdvanced);
    } catch (error) {
      this.heartbeats.splice(0, this.heartbeats.length, ...before.heartbeats);
      this.reporters.clear();
      before.reporters.forEach((value, key) => this.reporters.set(key, value));
      this.states.clear();
      before.states.forEach((value, key) => this.states.set(key, value));
      restores.forEach((restore) => restore());
      throw error;
    }
  }

  async deleteReceivedBefore(props: { cutoff: Date }): Promise<number> {
    const expired = this.heartbeats.filter(
      (heartbeat) => Date.parse(heartbeat.receivedAt) < props.cutoff.getTime(),
    );
    for (const heartbeat of expired) {
      this.heartbeats.splice(this.heartbeats.indexOf(heartbeat), 1);
      this.reporters.delete(heartbeat.id);
    }
    return expired.length;
  }

  async findOwn(props: {
    reportedBy: string;
    sessionId: string;
  }): Promise<AgentSessionState | null> {
    return this.states.get(`${props.reportedBy}/${props.sessionId}/`) ?? null;
  }

  async saveShortSummary(props: {
    reportedBy: string;
    sessionId: string;
    source: string;
    text: string;
  }): Promise<AgentSessionState | null> {
    const key = `${props.reportedBy}/${props.sessionId}/`;
    const current = this.states.get(key);
    if (current === undefined || current.summary !== props.source) {
      return null;
    }
    const saved = { ...current, shortSummary: props.text };
    this.states.set(key, saved);
    return saved;
  }

  async listUpdatedSince(props: {
    since: Date;
    workspaceId: string;
  }): Promise<AgentSessionState[]> {
    const states = [...this.states.values()].filter(
      (state) => state.workspaceId === props.workspaceId,
    );
    const updated = new Set(
      states
        .filter((state) => Date.parse(state.updatedAt) >= props.since.getTime())
        .map((state) => `${state.reportedBy}/${state.sessionId}`),
    );
    return states.filter((state) =>
      updated.has(`${state.reportedBy}/${state.sessionId}`),
    );
  }

  async listPluginsOnBench(props: {
    workspaceId: string;
    benchId: string;
    since: Date;
  }): Promise<AgentSessionPlugin[]> {
    return this.plugins.onBench({ ...props, states: this.states });
  }

  async markSilent(props: {
    working: SilenceCutoffs;
    waiting: SilenceCutoffs;
    whenMarked?: (marked: {
      state: AgentSessionState;
      transaction: DatabaseExecutor;
    }) => Promise<void>;
    whenFailed?: (error: Error) => void;
  }): Promise<AgentSessionState[]> {
    const changed: AgentSessionState[] = [];
    const states = [...this.states.values()];
    for (const [key, state] of this.states) {
      const updatedAt = Date.parse(state.updatedAt);
      const cutoffs =
        state.status === 'waiting' ? props.waiting : props.working;
      const liveness =
        updatedAt <= cutoffs.lostBefore.getTime() ? 'lost' : 'stale';
      const childIsFresh =
        state.agentId === null &&
        states.some(
          (child) =>
            child.agentId !== null &&
            child.reportedBy === state.reportedBy &&
            child.sessionId === state.sessionId &&
            (Date.parse(child.updatedAt) > cutoffs.staleBefore.getTime() ||
              child.status === 'question'),
        );
      if (
        (state.status === 'working' || state.status === 'waiting') &&
        updatedAt <= cutoffs.staleBefore.getTime() &&
        !childIsFresh &&
        state.liveness !== liveness
      ) {
        const marked = {
          ...state,
          liveness,
          livenessChangedAt: new Date().toISOString(),
        } as const;
        this.states.set(key, marked);
        try {
          await props.whenMarked?.({
            state: marked,
            transaction: inMemoryExecutor,
          });
        } catch (error) {
          this.states.set(key, state);
          if (props.whenFailed === undefined) {
            throw error;
          }
          props.whenFailed(
            error instanceof Error ? error : new Error(String(error)),
          );
          continue;
        }
        changed.push(marked);
      }
    }
    return changed;
  }

  private async store(
    record: AgentHeartbeatRecord,
    whenAdvanced:
      | ((advanced: {
          state: AgentSessionState;
          transaction: DatabaseExecutor;
        }) => Promise<void>)
      | undefined,
  ): Promise<RecordedAgentHeartbeat> {
    const { payload } = record.message;
    const stored = this.heartbeats.find(
      (heartbeat) =>
        this.reporters.get(heartbeat.id) === record.reportedBy &&
        heartbeat.sessionId === payload.sessionId &&
        heartbeat.seq === payload.seq,
    );
    if (stored !== undefined) {
      return { outcome: 'duplicate', heartbeat: stored, session: null };
    }

    const heartbeat: StoredAgentHeartbeat = {
      id: crypto.randomUUID(),
      reporterName: record.reporterName,
      benchId: record.benchId,
      sessionId: payload.sessionId,
      seq: payload.seq,
      agentId: payload.agentId ?? null,
      harness: payload.harness,
      status: payload.status,
      summary: payload.summary ?? null,
      question: payload.question ?? null,
      error: payload.error ?? null,
      taskId: payload.taskId ?? null,
      workspace: payload.workspace ?? null,
      machine: payload.machine ?? null,
      agent: payload.agent ?? null,
      emittedAt: record.message.emittedAt,
      receivedAt: new Date().toISOString(),
    };
    this.heartbeats.push(heartbeat);
    this.reporters.set(heartbeat.id, record.reportedBy);
    const session = this.advance({
      reportedBy: record.reportedBy,
      workspaceId: record.workspaceId,
      hue: record.hue,
      heartbeat,
      plugin: payload.plugin,
    });
    if (session !== null) {
      await whenAdvanced?.({ state: session, transaction: inMemoryExecutor });
    }
    return { outcome: 'created', heartbeat, session };
  }

  private advance(props: {
    reportedBy: string;
    workspaceId: string;
    hue: AgentSessionState['hue'];
    heartbeat: StoredAgentHeartbeat;
    plugin: AgentSessionPlugin['plugin'] | undefined;
  }): AgentSessionState | null {
    const { reportedBy, workspaceId, hue, heartbeat } = props;
    const key = `${reportedBy}/${heartbeat.sessionId}/${heartbeat.agentId ?? ''}`;
    const current = this.states.get(key);
    if (current !== undefined && current.highestSeq >= heartbeat.seq) {
      return null;
    }

    const state: AgentSessionState = {
      reportedBy,
      workspaceId,
      sessionId: heartbeat.sessionId,
      agentId: heartbeat.agentId,
      reporterName: heartbeat.reporterName,
      benchId: heartbeat.benchId,
      harness: heartbeat.harness,
      hue,
      status: heartbeat.status,
      liveness: 'live',
      livenessChangedAt:
        current?.liveness === 'live'
          ? current.livenessChangedAt
          : heartbeat.receivedAt,
      summary: heartbeat.summary ?? current?.summary ?? null,
      shortSummary:
        heartbeat.summary === null || heartbeat.summary === current?.summary
          ? (current?.shortSummary ?? null)
          : null,
      question: heartbeat.question,
      error: heartbeat.error,
      taskId: heartbeat.taskId ?? current?.taskId ?? null,
      workspace: heartbeat.workspace ?? current?.workspace ?? null,
      machine: heartbeat.machine ?? current?.machine ?? null,
      agent: heartbeat.agent ?? current?.agent ?? null,
      highestSeq: heartbeat.seq,
      startedAt: current?.startedAt ?? heartbeat.receivedAt,
      reportedAt: heartbeat.emittedAt,
      updatedAt: heartbeat.receivedAt,
    };
    this.states.set(key, state);
    this.plugins.remember(key, props.plugin);
    return state;
  }
}
