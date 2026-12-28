import { and, desc, eq, getTableColumns, gte, lt, min, sql } from 'drizzle-orm';
import { z } from 'zod';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import type {
  MajorBreakDecision,
  StoredMajorBreakDecision,
} from '#src/github-feed/contracts/major-break-decision/major-break-decision.ts';
import { majorBreakDecisionRetentionMilliseconds } from '#src/github-feed/definitions/major-break-decision-retention/major-break-decision-retention.ts';
import { majorBreakDecisionTable } from '#src/github-feed/repositories/major-break-decisions/major-break-decisions-table.ts';
import type {
  Database,
  DatabaseExecutor,
} from '#src/platform/services/database/database.ts';

const repositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** The most decisions one read answers. */
const decisionLimit = 200;

/** What Dash decided about failing default-branch workflows. Every call touches only the rows of the person it names, and a read only those reached through the workspace's connections. */
export interface MajorBreakDecisionRepository {
  /**
   * Keeps the decisions one read of `connectionId` reached for the person. A decision the
   * person's earlier read already reached stays one row, with `decidedAt` moved forward, its run
   * and link as this read showed them, and its matched rule as the first read showed it.
   */
  record(props: {
    workspaceId: string;
    userId: string;
    connectionId: string;
    decisions: readonly MajorBreakDecision[];
    decidedAt: Date;
  }): Promise<void>;
  /**
   * Deletes the person's decisions last reached more than 7 days before `decidedAt`, through every
   * workspace's connections.
   */
  pruneExpired(props: { userId: string; decidedAt: Date }): Promise<void>;
  /** The person's decisions first reached at or after `since`, the most recently first reached first, at most 200. */
  since(props: {
    userId: string;
    workspaceId: string;
    since: Date;
  }): Promise<StoredMajorBreakDecision[]>;
  /** When the person's oldest kept decision was first reached, or `null` when none is kept. */
  firstDecidedAt(props: {
    userId: string;
    workspaceId: string;
  }): Promise<Date | null>;
}

export class DrizzleMajorBreakDecisionRepository implements MajorBreakDecisionRepository {
  private readonly database: Database;

  constructor(props: z.input<typeof repositoryPropsSchema>) {
    this.database = repositoryPropsSchema.parse(props).database;
  }

  async record(props: {
    workspaceId: string;
    userId: string;
    connectionId: string;
    decisions: readonly MajorBreakDecision[];
    decidedAt: Date;
  }): Promise<void> {
    if (props.decisions.length === 0) {
      return;
    }
    await this.database.inWorkspace(props.workspaceId, (tx) =>
      DrizzleMajorBreakDecisionRepository.upsert({ executor: tx, ...props }),
    );
  }

  /**
   * Retention covers every decision kept for the person, whichever workspace's connection
   * reached it, so it runs as the tables' owner. It belongs after `record`, which first moves
   * a decision reached again out of its reach.
   */
  async pruneExpired(props: {
    userId: string;
    decidedAt: Date;
  }): Promise<void> {
    await this.database.system
      .delete(majorBreakDecisionTable)
      .where(
        and(
          eq(majorBreakDecisionTable.userId, props.userId),
          lt(
            majorBreakDecisionTable.decidedAt,
            new Date(
              props.decidedAt.getTime() -
                majorBreakDecisionRetentionMilliseconds,
            ),
          ),
        ),
      );
  }

  async since(props: {
    userId: string;
    workspaceId: string;
    since: Date;
  }): Promise<StoredMajorBreakDecision[]> {
    const rows = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select(getTableColumns(majorBreakDecisionTable))
        .from(majorBreakDecisionTable)
        .innerJoin(
          connectionTable,
          eq(majorBreakDecisionTable.connectionId, connectionTable.id),
        )
        .where(
          and(
            eq(majorBreakDecisionTable.userId, props.userId),
            eq(connectionTable.workspaceId, props.workspaceId),
            gte(majorBreakDecisionTable.firstDecidedAt, props.since),
          ),
        )
        .orderBy(
          desc(majorBreakDecisionTable.firstDecidedAt),
          desc(majorBreakDecisionTable.id),
        )
        .limit(decisionLimit),
    );
    return rows.map((row) => ({
      connectionId: row.connectionId,
      repository: row.repository,
      workflow: row.workflow,
      branch: row.branch,
      runNumber: row.runNumber,
      runUrl: row.runUrl,
      ranAt: row.ranAt,
      outcome: row.outcome,
      reason: row.reason,
      rule:
        row.matchedRepository === null || row.matchedPattern === null
          ? null
          : { repository: row.matchedRepository, pattern: row.matchedPattern },
      firstDecidedAt: row.firstDecidedAt,
      decidedAt: row.decidedAt,
    }));
  }

  async firstDecidedAt(props: {
    userId: string;
    workspaceId: string;
  }): Promise<Date | null> {
    const [row] = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select({ first: min(majorBreakDecisionTable.firstDecidedAt) })
        .from(majorBreakDecisionTable)
        .innerJoin(
          connectionTable,
          eq(majorBreakDecisionTable.connectionId, connectionTable.id),
        )
        .where(
          and(
            eq(majorBreakDecisionTable.userId, props.userId),
            eq(connectionTable.workspaceId, props.workspaceId),
          ),
        ),
    );
    return row?.first ?? null;
  }

  private static async upsert(props: {
    executor: DatabaseExecutor;
    userId: string;
    connectionId: string;
    decisions: readonly MajorBreakDecision[];
    decidedAt: Date;
  }): Promise<void> {
    await props.executor
      .insert(majorBreakDecisionTable)
      .values(
        props.decisions.map((decision) => ({
          userId: props.userId,
          connectionId: props.connectionId,
          repository: decision.repository,
          workflow: decision.workflow,
          branch: decision.branch,
          runNumber: decision.runNumber,
          runUrl: decision.runUrl,
          ranAt: decision.ranAt,
          outcome: decision.outcome,
          reason: decision.reason,
          matchedRepository: decision.rule?.repository ?? null,
          matchedPattern: decision.rule?.pattern ?? null,
          firstDecidedAt: props.decidedAt,
          decidedAt: props.decidedAt,
        })),
      )
      .onConflictDoUpdate({
        target: [
          majorBreakDecisionTable.userId,
          majorBreakDecisionTable.connectionId,
          majorBreakDecisionTable.repository,
          majorBreakDecisionTable.workflow,
          majorBreakDecisionTable.runNumber,
          majorBreakDecisionTable.reason,
        ],
        set: {
          branch: sql`excluded.branch`,
          runUrl: sql`excluded.run_url`,
          ranAt: sql`excluded.ran_at`,
          decidedAt: sql`excluded.decided_at`,
        },
      });
  }
}
