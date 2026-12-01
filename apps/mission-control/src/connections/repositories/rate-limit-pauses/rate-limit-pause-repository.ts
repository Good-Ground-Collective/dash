import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';

import { connectionRateLimitPauseTable } from '#src/connections/repositories/rate-limit-pauses/rate-limit-pauses-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const drizzleRateLimitPauseRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** The pause a provider's rate limit puts on a connection, shared by every read made with its credential so a limit hit by one holds back all of them. */
export interface RateLimitPauseRepository {
  /** When reads of the connection may start again, or null when it was never paused. A time already past means the pause is over: callers compare it with now. */
  pausedUntil(props: { connectionId: string }): Promise<Date | null>;
  /** Holds back reads of the connection until `until`. A later pause already held stays. */
  pause(props: { connectionId: string; until: Date }): Promise<void>;
}

export class DrizzleRateLimitPauseRepository implements RateLimitPauseRepository {
  private readonly database: Database;

  constructor(
    props: z.input<typeof drizzleRateLimitPauseRepositoryPropsSchema>,
  ) {
    this.database =
      drizzleRateLimitPauseRepositoryPropsSchema.parse(props).database;
  }

  async pausedUntil(props: { connectionId: string }): Promise<Date | null> {
    const [row] = await this.database.orm
      .select({ pausedUntil: connectionRateLimitPauseTable.pausedUntil })
      .from(connectionRateLimitPauseTable)
      .where(
        eq(connectionRateLimitPauseTable.connectionId, props.connectionId),
      );
    return row?.pausedUntil ?? null;
  }

  async pause(props: { connectionId: string; until: Date }): Promise<void> {
    await this.database.orm
      .insert(connectionRateLimitPauseTable)
      .values({ connectionId: props.connectionId, pausedUntil: props.until })
      .onConflictDoUpdate({
        target: connectionRateLimitPauseTable.connectionId,
        set: {
          pausedUntil: sql`greatest(${connectionRateLimitPauseTable.pausedUntil}, excluded.paused_until)`,
        },
      });
  }
}
