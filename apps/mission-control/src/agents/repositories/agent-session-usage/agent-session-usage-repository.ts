import { sql } from 'drizzle-orm';
import { z } from 'zod';

import type {
  AgentSessionUsageTotals,
  AgentUsageSample,
} from '#src/agents/contracts/agent-session-usage.ts';
import { agentSessionUsageTable } from '#src/agents/repositories/agent-session-usage/agent-session-usage-table.ts';
import { AgentSessionUsageRows } from '#src/agents/repositories/agent-session-usage/agent-session-usage-rows.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const drizzleAgentSessionUsageRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export interface AgentSessionUsageRepository {
  /** Keeps each sample as the reporting principal's usage for its session. A sample for an interval already held replaces it only when read later, so an exporter's retry changes nothing. Answers the totals of each session whose usage changed. */
  record(props: {
    reportedBy: string;
    samples: readonly AgentUsageSample[];
  }): Promise<AgentSessionUsageTotals[]>;
  /** The totals of each listed session that has any usage. A session is its `(reportedBy, sessionId)`. */
  totalsFor(props: {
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
    samples: readonly AgentUsageSample[];
  }): Promise<AgentSessionUsageTotals[]> {
    const changed = await this.database.orm.transaction(async (transaction) => {
      const changedSessions = new Set<string>();
      for (const sample of props.samples) {
        const written = await transaction
          .insert(agentSessionUsageTable)
          .values({ ...sample, reportedBy: props.reportedBy })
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
              timeUnixNano: sample.timeUnixNano,
              value: sample.value,
              updatedAt: sql`now()`,
            },
            setWhere: sql`${agentSessionUsageTable.timeUnixNano} < ${sample.timeUnixNano}`,
          })
          .returning({ sessionId: agentSessionUsageTable.sessionId });
        if (written.length > 0) {
          changedSessions.add(sample.sessionId);
        }
      }
      return [...changedSessions];
    });

    return this.totalsFor({
      sessions: changed.map((sessionId) => ({
        reportedBy: props.reportedBy,
        sessionId,
      })),
    });
  }

  async totalsFor(props: {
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
    const rows = await this.database.orm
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
      );
    return AgentSessionUsageRows.totals(rows);
  }
}
