import { and, eq, isNotNull, sql } from 'drizzle-orm';
import { z } from 'zod';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import { connectionJiraCredentialTable } from '#src/connections/repositories/jira-sites/jira-sites-table.ts';
import type { JiraDueTarget } from '#src/jira-due/contracts/jira-due-target.ts';
import { jiraDueSyncTable } from '#src/jira-due/repositories/jira-due-targets/jira-due-sync-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const drizzleJiraDueTargetRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export interface JiraDueTargetRepository {
  /** The Jira connections that hold credentials and a connecting person, least recently tried first so a capped run still reaches every one in turn. */
  targets(props: {
    connectionId?: string;
    limit: number;
  }): Promise<JiraDueTarget[]>;
  /** Notes a read that worked, and lifts any pause. `truncated` is whether the cap cut the read short. */
  recordSuccess(props: {
    connectionId: string;
    attemptedAt: Date;
    truncated: boolean;
  }): Promise<void>;
  /** Notes why a read failed. With `rateLimitedUntil`, no read of the connection starts before then. */
  recordFailure(props: {
    connectionId: string;
    attemptedAt: Date;
    error: string;
    rateLimitedUntil?: Date | undefined;
  }): Promise<void>;
}

export class DrizzleJiraDueTargetRepository implements JiraDueTargetRepository {
  private readonly database: Database;

  constructor(
    props: z.input<typeof drizzleJiraDueTargetRepositoryPropsSchema>,
  ) {
    this.database =
      drizzleJiraDueTargetRepositoryPropsSchema.parse(props).database;
  }

  async targets(props: {
    connectionId?: string;
    limit: number;
  }): Promise<JiraDueTarget[]> {
    const rows = await this.database.orm
      .select({
        connectionId: connectionTable.id,
        connectedBy: connectionTable.connectedBy,
        lastAttemptedAt: jiraDueSyncTable.lastAttemptedAt,
        rateLimitedUntil: jiraDueSyncTable.rateLimitedUntil,
      })
      .from(connectionTable)
      .innerJoin(
        connectionJiraCredentialTable,
        eq(connectionJiraCredentialTable.connectionId, connectionTable.id),
      )
      .leftJoin(
        jiraDueSyncTable,
        eq(jiraDueSyncTable.connectionId, connectionTable.id),
      )
      .where(
        and(
          eq(connectionTable.provider, 'jira'),
          eq(connectionTable.kind, 'guest'),
          isNotNull(connectionTable.connectedBy),
          props.connectionId === undefined
            ? undefined
            : eq(connectionTable.id, props.connectionId),
        ),
      )
      .orderBy(sql`${jiraDueSyncTable.lastAttemptedAt} asc nulls first`)
      .limit(props.limit);

    return rows.flatMap(({ connectedBy, ...row }) =>
      connectedBy === null ? [] : [{ ...row, connectedBy }],
    );
  }

  async recordSuccess(props: {
    connectionId: string;
    attemptedAt: Date;
    truncated: boolean;
  }): Promise<void> {
    const synced = {
      lastAttemptedAt: props.attemptedAt,
      lastSyncedAt: props.attemptedAt,
      lastError: null,
      truncated: props.truncated,
      rateLimitedUntil: null,
    };
    await this.database.orm
      .insert(jiraDueSyncTable)
      .values({ connectionId: props.connectionId, ...synced })
      .onConflictDoUpdate({
        target: jiraDueSyncTable.connectionId,
        set: synced,
      });
  }

  async recordFailure(props: {
    connectionId: string;
    attemptedAt: Date;
    error: string;
    rateLimitedUntil?: Date | undefined;
  }): Promise<void> {
    const failed = {
      lastAttemptedAt: props.attemptedAt,
      lastError: props.error,
      rateLimitedUntil: props.rateLimitedUntil ?? null,
    };
    await this.database.orm
      .insert(jiraDueSyncTable)
      .values({ connectionId: props.connectionId, ...failed })
      .onConflictDoUpdate({
        target: jiraDueSyncTable.connectionId,
        set: failed,
      });
  }
}
