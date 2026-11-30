import type { FollowableWork } from '@dash/integrations-core';
import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';

import { connectionJiraFollowTable } from '#src/connections/repositories/jira-follows/jira-follows-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

/** The ideas and epics followed on one Jira site, by key. */
export interface JiraFollowRepository {
  /** What was followed on the site, by key. */
  list(props: { connectionId: string }): Promise<FollowableWork[]>;
  /** The keys followed on the site, for the tracker that reads them. */
  keysOf(props: { connectionId: string }): Promise<string[]>;
  /** Follows the work, or refreshes its summary and kind when it is already followed. */
  follow(props: { connectionId: string; work: FollowableWork }): Promise<void>;
  /** Stops following the key. False when it wasn't followed. */
  unfollow(props: { connectionId: string; key: string }): Promise<boolean>;
}

const drizzleJiraFollowRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export class DrizzleJiraFollowRepository implements JiraFollowRepository {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzleJiraFollowRepositoryPropsSchema>) {
    this.database =
      drizzleJiraFollowRepositoryPropsSchema.parse(props).database;
  }

  async list(props: { connectionId: string }): Promise<FollowableWork[]> {
    const rows = await this.database.orm
      .select({
        key: connectionJiraFollowTable.issueKey,
        summary: connectionJiraFollowTable.summary,
        kind: connectionJiraFollowTable.kind,
      })
      .from(connectionJiraFollowTable)
      .where(eq(connectionJiraFollowTable.connectionId, props.connectionId))
      .orderBy(
        asc(connectionJiraFollowTable.createdAt),
        asc(connectionJiraFollowTable.issueKey),
      );
    return rows;
  }

  async keysOf(props: { connectionId: string }): Promise<string[]> {
    return (await this.list(props)).map(({ key }) => key);
  }

  async follow(props: {
    connectionId: string;
    work: FollowableWork;
  }): Promise<void> {
    const { work } = props;
    await this.database.orm
      .insert(connectionJiraFollowTable)
      .values({
        connectionId: props.connectionId,
        issueKey: work.key,
        summary: work.summary,
        kind: work.kind,
      })
      .onConflictDoUpdate({
        target: [
          connectionJiraFollowTable.connectionId,
          connectionJiraFollowTable.issueKey,
        ],
        set: { summary: work.summary, kind: work.kind },
      });
  }

  async unfollow(props: {
    connectionId: string;
    key: string;
  }): Promise<boolean> {
    const removed = await this.database.orm
      .delete(connectionJiraFollowTable)
      .where(
        and(
          eq(connectionJiraFollowTable.connectionId, props.connectionId),
          eq(connectionJiraFollowTable.issueKey, props.key),
        ),
      )
      .returning({ key: connectionJiraFollowTable.issueKey });
    return removed.length > 0;
  }
}
