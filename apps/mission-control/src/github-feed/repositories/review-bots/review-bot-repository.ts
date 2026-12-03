import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import { githubConnectionReviewBotsTable } from '#src/github-feed/repositories/review-bots/review-bots-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const repositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** The review bots each GitHub connection lists. */
export interface ReviewBotRepository {
  /** The saved list of each of `connectionIds` that has one. A connection with none is left out. */
  listsFor(props: {
    connectionIds: readonly string[];
  }): Promise<Map<string, string[]>>;
  /** Saves `logins` as the connection's whole list, an empty one included. */
  replace(props: { connectionId: string; logins: string[] }): Promise<void>;
  /** Whether `userId` made the GitHub connection, whether it is an installation or a guest token. */
  madeBy(props: { connectionId: string; userId: string }): Promise<boolean>;
}

export class DrizzleReviewBotRepository implements ReviewBotRepository {
  private readonly database: Database;

  constructor(props: z.input<typeof repositoryPropsSchema>) {
    this.database = repositoryPropsSchema.parse(props).database;
  }

  async listsFor(props: {
    connectionIds: readonly string[];
  }): Promise<Map<string, string[]>> {
    if (props.connectionIds.length === 0) {
      return new Map();
    }
    const rows = await this.database.orm
      .select({
        connectionId: githubConnectionReviewBotsTable.connectionId,
        logins: githubConnectionReviewBotsTable.logins,
      })
      .from(githubConnectionReviewBotsTable)
      .where(
        inArray(githubConnectionReviewBotsTable.connectionId, [
          ...props.connectionIds,
        ]),
      );

    return new Map(
      rows.map(({ connectionId, logins }) => [connectionId, logins]),
    );
  }

  async replace(props: {
    connectionId: string;
    logins: string[];
  }): Promise<void> {
    await this.database.orm
      .insert(githubConnectionReviewBotsTable)
      .values({ connectionId: props.connectionId, logins: props.logins })
      .onConflictDoUpdate({
        target: githubConnectionReviewBotsTable.connectionId,
        set: { logins: props.logins, updatedAt: new Date() },
      });
  }

  async madeBy(props: {
    connectionId: string;
    userId: string;
  }): Promise<boolean> {
    const rows = await this.database.orm
      .select({ id: connectionTable.id })
      .from(connectionTable)
      .where(
        and(
          eq(connectionTable.id, props.connectionId),
          eq(connectionTable.provider, 'github'),
          eq(connectionTable.connectedBy, props.userId),
        ),
      );
    return rows.length > 0;
  }
}
