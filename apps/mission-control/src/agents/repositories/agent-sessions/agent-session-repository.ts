import {
  and,
  asc,
  desc,
  eq,
  gte,
  isNotNull,
  lte,
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { z } from 'zod';

import type { AgentSessionPlugin } from '#src/agents/contracts/agent-session-plugin.ts';
import type { AgentSessionState } from '#src/agents/contracts/agent-session.ts';
import type { AgentLiveness } from '#src/agents/definitions/agent-liveness/agent-liveness.ts';
import { AgentSessionRows } from '#src/agents/repositories/agent-sessions/agent-session-rows.ts';
import {
  agentSessionTable,
  parentAgentId,
} from '#src/agents/repositories/agent-sessions/agent-sessions-table.ts';
import type {
  Database,
  DatabaseExecutor,
} from '#src/platform/services/database/database.ts';

const drizzleAgentSessionRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** When a status's rows count as stale and as lost: rows last updated at or before `staleBefore` are stale, and at or before `lostBefore` lost. */
export interface SilenceCutoffs {
  staleBefore: Date;
  lostBefore: Date;
}

export interface AgentSessionRepository {
  /** The session's own row, or `null` while only its subagents have reported or nothing has. */
  findOwn(props: {
    workspaceId: string;
    reportedBy: string;
    sessionId: string;
  }): Promise<AgentSessionState | null>;
  /** Keeps `text` as the one-line summary of `source`, but only while the session's own `summary` is still `source`. Answers the session's own state as it now stands, or `null` when it has moved on or isn't there. */
  saveShortSummary(props: {
    workspaceId: string;
    reportedBy: string;
    sessionId: string;
    source: string;
    text: string;
  }): Promise<AgentSessionState | null>;
  /** Every row of each of the workspace's sessions where the session or any subagent was updated at or after `since`, oldest first. A session is its `(reportedBy, sessionId)`. */
  listUpdatedSince(props: {
    since: Date;
    workspaceId: string;
  }): Promise<AgentSessionState[]>;
  /** The workspace's sessions reported through the bench's key, updated at or after `since` and not lost, that have reported the plugin version their hooks run, most recently updated first. Only a session's own row counts, not its subagents'. Two workspaces may each hold a bench with the same id, so the bench is named by both. */
  listPluginsOnBench(props: {
    workspaceId: string;
    benchId: string;
    since: Date;
  }): Promise<AgentSessionPlugin[]>;
  /**
   * Marks every `working` row by the `working` cutoffs and every `waiting` row by the `waiting`
   * cutoffs: last updated at or before `staleBefore` is `stale`, and at or before `lostBefore` is
   * `lost`. Rows in any other status, and rows already marked so, are left alone. A session's own
   * row is also left alone while any of its subagents was updated after its own status's
   * `staleBefore` or is waiting on a question. Each row is marked in a transaction of its own, in
   * which `whenMarked` runs on `transaction`: if it throws, that row's mark is rolled back and the
   * error goes to `whenFailed`, or is thrown when there is none, and the sweep goes on with the
   * next row. Answers the rows whose liveness changed and committed.
   */
  markSilent(props: {
    working: SilenceCutoffs;
    waiting: SilenceCutoffs;
    whenMarked?: (marked: {
      state: AgentSessionState;
      transaction: DatabaseExecutor;
    }) => Promise<void>;
    whenFailed?: (error: Error) => void;
  }): Promise<AgentSessionState[]>;
}

export class DrizzleAgentSessionRepository implements AgentSessionRepository {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzleAgentSessionRepositoryPropsSchema>) {
    this.database =
      drizzleAgentSessionRepositoryPropsSchema.parse(props).database;
  }

  async findOwn(props: {
    workspaceId: string;
    reportedBy: string;
    sessionId: string;
  }): Promise<AgentSessionState | null> {
    const [row] = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select()
        .from(agentSessionTable)
        .where(
          and(
            eq(agentSessionTable.reportedBy, props.reportedBy),
            eq(agentSessionTable.sessionId, props.sessionId),
            eq(agentSessionTable.agentId, parentAgentId),
          ),
        ),
    );
    return row === undefined ? null : AgentSessionRows.state(row);
  }

  async saveShortSummary(props: {
    workspaceId: string;
    reportedBy: string;
    sessionId: string;
    source: string;
    text: string;
  }): Promise<AgentSessionState | null> {
    const [row] = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .update(agentSessionTable)
        .set({ shortSummary: props.text, shortSummarySource: props.source })
        .where(
          and(
            eq(agentSessionTable.reportedBy, props.reportedBy),
            eq(agentSessionTable.sessionId, props.sessionId),
            eq(agentSessionTable.agentId, parentAgentId),
            eq(agentSessionTable.summary, props.source),
          ),
        )
        .returning(),
    );
    return row === undefined ? null : AgentSessionRows.state(row);
  }

  async listUpdatedSince(props: {
    since: Date;
    workspaceId: string;
  }): Promise<AgentSessionState[]> {
    const rows = await this.database.inWorkspace(props.workspaceId, (tx) => {
      const updated = tx
        .selectDistinct({
          reportedBy: agentSessionTable.reportedBy,
          sessionId: agentSessionTable.sessionId,
        })
        .from(agentSessionTable)
        .where(
          and(
            eq(agentSessionTable.workspaceId, props.workspaceId),
            gte(agentSessionTable.updatedAt, props.since),
          ),
        );

      return tx
        .select()
        .from(agentSessionTable)
        .where(
          and(
            eq(agentSessionTable.workspaceId, props.workspaceId),
            sql`(${agentSessionTable.reportedBy}, ${agentSessionTable.sessionId}) in ${updated}`,
          ),
        )
        .orderBy(
          asc(agentSessionTable.startedAt),
          asc(agentSessionTable.agentId),
          asc(agentSessionTable.sessionId),
          asc(agentSessionTable.reportedBy),
        );
    });
    return rows.map((row) => AgentSessionRows.state(row));
  }

  async listPluginsOnBench(props: {
    workspaceId: string;
    benchId: string;
    since: Date;
  }): Promise<AgentSessionPlugin[]> {
    const rows = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select()
        .from(agentSessionTable)
        .where(
          and(
            eq(agentSessionTable.workspaceId, props.workspaceId),
            eq(agentSessionTable.benchId, props.benchId),
            eq(agentSessionTable.agentId, parentAgentId),
            isNotNull(agentSessionTable.plugin),
            ne(agentSessionTable.liveness, 'lost'),
            gte(agentSessionTable.updatedAt, props.since),
          ),
        )
        .orderBy(desc(agentSessionTable.updatedAt)),
    );
    return rows.flatMap((row) => AgentSessionRows.pluginReport(row));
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
    const system = this.database.system;
    const silence = sql<AgentLiveness>`case when ${agentSessionTable.status} = 'waiting' then ${DrizzleAgentSessionRepository.silenceBy(props.waiting)} else ${DrizzleAgentSessionRepository.silenceBy(props.working)} end`;
    const eligible = and(
      or(
        DrizzleAgentSessionRepository.silentIn({
          status: 'working',
          cutoffs: props.working,
        }),
        DrizzleAgentSessionRepository.silentIn({
          status: 'waiting',
          cutoffs: props.waiting,
        }),
      ),
      sql`${agentSessionTable.liveness} <> ${silence}`,
    );
    const candidates = await system
      .select({
        reportedBy: agentSessionTable.reportedBy,
        sessionId: agentSessionTable.sessionId,
        agentId: agentSessionTable.agentId,
      })
      .from(agentSessionTable)
      .where(eligible);

    const changed: AgentSessionState[] = [];
    for (const candidate of candidates) {
      try {
        const state = await this.markOne({
          ...props,
          candidate,
          silence,
          eligible,
        });
        if (state !== null) {
          changed.push(state);
        }
      } catch (error) {
        if (props.whenFailed === undefined) {
          throw error;
        }
        props.whenFailed(
          error instanceof Error ? error : new Error(String(error)),
        );
      }
    }
    return changed;
  }

  private markOne(props: {
    candidate: { reportedBy: string; sessionId: string; agentId: string };
    silence: SQL<AgentLiveness>;
    eligible: SQL | undefined;
    whenMarked?: (marked: {
      state: AgentSessionState;
      transaction: DatabaseExecutor;
    }) => Promise<void>;
  }): Promise<AgentSessionState | null> {
    const { candidate } = props;
    return this.database.system.transaction(async (transaction) => {
      const [row] = await transaction
        .update(agentSessionTable)
        .set({ liveness: props.silence, livenessChangedAt: sql`now()` })
        .where(
          and(
            props.eligible,
            eq(agentSessionTable.reportedBy, candidate.reportedBy),
            eq(agentSessionTable.sessionId, candidate.sessionId),
            eq(agentSessionTable.agentId, candidate.agentId),
          ),
        )
        .returning();
      if (row === undefined) {
        return null;
      }
      const state = AgentSessionRows.state(row);
      await props.whenMarked?.({ state, transaction });
      return state;
    });
  }

  private static silenceBy(cutoffs: SilenceCutoffs): SQL<AgentLiveness> {
    return sql<AgentLiveness>`case when ${lte(agentSessionTable.updatedAt, cutoffs.lostBefore)} then 'lost' else 'stale' end`;
  }

  private static silentIn(props: {
    status: 'working' | 'waiting';
    cutoffs: SilenceCutoffs;
  }): SQL | undefined {
    return and(
      eq(agentSessionTable.status, props.status),
      lte(agentSessionTable.updatedAt, props.cutoffs.staleBefore),
      sql`(agent_session.agent_id <> ${parentAgentId} or not exists (select 1 from agent_session child where child.reported_by = agent_session.reported_by and child.session_id = agent_session.session_id and child.agent_id <> ${parentAgentId} and (child.updated_at > ${props.cutoffs.staleBefore} or child.status = 'question')))`,
    );
  }
}
