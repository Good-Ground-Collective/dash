import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';

import type { Presence } from '#src/presence/contracts/presence.ts';
import { userPresenceTable } from '#src/presence/repositories/user-presence/user-presence-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const repositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export interface UserPresenceRepository {
  /** Whether the person is away. Not away, with no time, for a person who never switched it. */
  read(props: { userId: string }): Promise<Presence>;
  /** Stores the person's choice, replacing the one before, and answers it as stored. */
  setAway(props: { userId: string; away: boolean }): Promise<Presence>;
}

export class DrizzleUserPresenceRepository implements UserPresenceRepository {
  private readonly database: Database;

  constructor(props: z.input<typeof repositoryPropsSchema>) {
    this.database = repositoryPropsSchema.parse(props).database;
  }

  async read(props: { userId: string }): Promise<Presence> {
    const [row] = await this.database.system
      .select({
        away: userPresenceTable.away,
        updatedAt: userPresenceTable.updatedAt,
      })
      .from(userPresenceTable)
      .where(eq(userPresenceTable.userId, props.userId));
    return {
      away: row?.away ?? false,
      updatedAt: row?.updatedAt.toISOString() ?? null,
    };
  }

  async setAway(props: { userId: string; away: boolean }): Promise<Presence> {
    const [row] = await this.database.system
      .insert(userPresenceTable)
      .values({ userId: props.userId, away: props.away })
      .onConflictDoUpdate({
        target: userPresenceTable.userId,
        set: { away: props.away, updatedAt: sql`now()` },
      })
      .returning({
        away: userPresenceTable.away,
        updatedAt: userPresenceTable.updatedAt,
      });
    return {
      away: props.away,
      updatedAt: row?.updatedAt.toISOString() ?? null,
    };
  }
}
