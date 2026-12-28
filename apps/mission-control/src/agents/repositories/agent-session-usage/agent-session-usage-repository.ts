import { asc, lt, max, sql } from 'drizzle-orm';
import { z } from 'zod';

import type {
  AgentSessionUsageTotals,
  AgentUsageSample,
} from '#src/agents/contracts/agent-session-usage.ts';
import { agentSessionUsageTable } from '#src/agents/repositories/agent-session-usage/agent-session-usage-table.ts';
import { AgentSessionUsageTally } from '#src/agents/repositories/agent-session-usage/agent-session-usage-tally.ts';
import type {
  Database,
  DatabaseExecutor,
} from '#src/platform/services/database/database.ts';

const drizzleAgentSessionUsageRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export interface AgentSessionUsageRepository {
  /** Keeps each sample as the reporting principal's usage for its session, in its workspace. A sample for an interval already held replaces it only when read later, so an exporter's retry changes nothing. Answers the totals of each session whose usage changed. */
  record(props: {
    reportedBy: string;
    workspaceId: string;
    samples: readonly AgentUsageSample[];
  }): Promise<AgentSessionUsageTotals[]>;
  /** Deletes all usage of each session, `(reportedBy, sessionId)`, whose latest change is before `cutoff`, and answers how many rows. A session with any row changed since keeps all of them. */
  deleteUpdatedBefore(props: { cutoff: Date }): Promise<number>;
  /** The totals of each listed session that has any usage, ordered by `reportedBy` then `sessionId`, compared bytewise. A session is its `(reportedBy, sessionId)`. */
  totalsFor(props: {
    workspaceId: string;
    sessions: readonly { reportedBy: string; sessionId: string }[];
  }): Promise<AgentSessionUsageTotals[]>;
}

export class DrizzleAgentSessionUsageRepository implements AgentSessionUsageRepository {
  private readonly database: Database;

  constructor(
    props: z.input<typeof drizzleAgentSessionUsageRepositoryPropsSchema>,
  ) {
    this.database =
      drizzleAgentSessionUsageRepositoryPropsSchema.parse(props).database;
  }

  async record(props: {
    reportedBy: string;
    workspaceId: string;
    samples: readonly AgentUsageSample[];
  }): Promise<AgentSessionUsageTotals[]> {
    const latest = DrizzleAgentSessionUsageRepository.latestPerInterval(
      props.samples,
    );
    if (latest.length === 0) {
      return [];
    }

    return this.database.inWorkspace(props.workspaceId, async (tx) => {
      const written = await tx
        .insert(agentSessionUsageTable)
        .values(
          latest.map((sample) => ({
            ...sample,
            reportedBy: props.reportedBy,
            workspaceId: props.workspaceId,
          })),
        )
        .onConflictDoUpdate({
          target: [
            agentSessionUsageTable.reportedBy,
            agentSessionUsageTable.sessionId,
            agentSessionUsageTable.measure,
            agentSessionUsageTable.model,
            agentSessionUsageTable.series,
            agentSessionUsageTable.startTimeUnixNano,
          ],
          set: {
            workspaceId: sql`excluded.workspace_id`,
            timeUnixNano: sql`excluded.time_unix_nano`,
            value: sql`excluded.value`,
            updatedAt: sql`now()`,
          },
          setWhere: sql`${agentSessionUsageTable.timeUnixNano} < excluded.time_unix_nano`,
        })
        .returning({ sessionId: agentSessionUsageTable.sessionId });

      return DrizzleAgentSessionUsageRepository.totalsOn({
        executor: tx,
        sessions: [...new Set(written.map((row) => row.sessionId))].map(
          (sessionId) => ({ reportedBy: props.reportedBy, sessionId }),
        ),
      });
    });
  }

  async deleteUpdatedBefore(props: { cutoff: Date }): Promise<number> {
    const quiet = this.database.system
      .select({
        reportedBy: agentSessionUsageTable.reportedBy,
        sessionId: agentSessionUsageTable.sessionId,
      })
      .from(agentSessionUsageTable)
      .groupBy(
        agentSessionUsageTable.reportedBy,
        agentSessionUsageTable.sessionId,
      )
      .having(lt(max(agentSessionUsageTable.updatedAt), props.cutoff));
    const deleted = await this.database.system
      .delete(agentSessionUsageTable)
      .where(
        sql`(${agentSessionUsageTable.reportedBy}, ${agentSessionUsageTable.sessionId}) in (${quiet})`,
      )
      .returning({ sessionId: agentSessionUsageTable.sessionId });
    return deleted.length;
  }

  async totalsFor(props: {
    workspaceId: string;
    sessions: readonly { reportedBy: string; sessionId: string }[];
  }): Promise<AgentSessionUsageTotals[]> {
    if (props.sessions.length === 0) {
      return [];
    }
    return this.database.inWorkspace(props.workspaceId, (tx) =>
      DrizzleAgentSessionUsageRepository.totalsOn({
        executor: tx,
        sessions: props.sessions,
      }),
    );
  }

  private static async totalsOn(props: {
    executor: DatabaseExecutor;
    sessions: readonly { reportedBy: string; sessionId: string }[];
  }): Promise<AgentSessionUsageTotals[]> {
    if (props.sessions.length === 0) {
      return [];
    }

    const listed = sql.join(
      props.sessions.map(
        (session) => sql`(${session.reportedBy}::uuid, ${session.sessionId})`,
      ),
      sql`, `,
    );
    const rows = await props.executor
      .select({
        reportedBy: agentSessionUsageTable.reportedBy,
        sessionId: agentSessionUsageTable.sessionId,
        measure: agentSessionUsageTable.measure,
        total: sql<number>`sum(${agentSessionUsageTable.value})`.mapWith(
          Number,
        ),
        models: sql<
          string[]
        >`array_agg(distinct ${agentSessionUsageTable.model})`,
      })
      .from(agentSessionUsageTable)
      .where(
        sql`(${agentSessionUsageTable.reportedBy}, ${agentSessionUsageTable.sessionId}) in (${listed})`,
      )
      .groupBy(
        agentSessionUsageTable.reportedBy,
        agentSessionUsageTable.sessionId,
        agentSessionUsageTable.measure,
      )
      .orderBy(
        asc(agentSessionUsageTable.reportedBy),
        asc(sql`${agentSessionUsageTable.sessionId} collate "C"`),
        asc(sql`${agentSessionUsageTable.measure} collate "C"`),
      );
    return AgentSessionUsageTally.totals(rows);
  }

  private static latestPerInterval(
    samples: readonly AgentUsageSample[],
  ): AgentUsageSample[] {
    const latest = new Map<string, AgentUsageSample>();
    for (const sample of samples) {
      const key = [
        sample.sessionId,
        sample.measure,
        sample.model,
        sample.series,
        sample.startTimeUnixNano,
      ].join('/');
      const held = latest.get(key);
      if (held === undefined || held.timeUnixNano < sample.timeUnixNano) {
        latest.set(key, sample);
      }
    }
    return [...latest.values()];
  }
}
