import { inArray } from 'drizzle-orm';
import { z } from 'zod';

import type { PersonName } from '#src/auth/contracts/person-name.ts';
import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const drizzlePersonNamesPropsSchema = z.object({
  database: z.custom<Database>(),
});

export interface PersonNames {
  /** The people among `userIds` by id. An account that no longer exists is left out. */
  named(userIds: readonly string[]): Promise<Map<string, PersonName>>;
}

export class DrizzlePersonNames implements PersonNames {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzlePersonNamesPropsSchema>) {
    this.database = drizzlePersonNamesPropsSchema.parse(props).database;
  }

  async named(userIds: readonly string[]): Promise<Map<string, PersonName>> {
    if (userIds.length === 0) {
      return new Map();
    }

    const rows = await this.database.system
      .select({ userId: userTable.id, name: userTable.name })
      .from(userTable)
      .where(inArray(userTable.id, [...userIds]));
    return new Map(rows.map((person) => [person.userId, person]));
  }
}
