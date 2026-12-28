import type { FollowableWork } from '@dash/integrations-core';
import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';

import { connectionJiraFollowTable } from '#src/connections/repositories/jira-follows/jira-follows-table.ts';
import type {
  Database,
  DatabaseExecutor,
} from '#src/platform/services/database/database.ts';

/** The ideas and epics followed on one Jira site, by key. */
export interface JiraFollowRepository {
  /** What was followed on the site, by key. */
  list(props: {
    workspaceId: string;
    connectionId: string;
  }): Promise<FollowableWork[]>;
  /** The keys followed on the site, for the tracker that reads them. */
  keysOf(props: { connectionId: string }): Promise<string[]>;
  /** Follows the work, or refreshes its summary and kind when it is already followed. */
  follow(props: {
    workspaceId: string;
    connectionId: string;
    work: FollowableWork;
  }): Promise<void>;
  /** Stops following the key. False when it wasn't followed. */
  unfollow(props: {
    workspaceId: string;
    connectionId: string;
    key: string;
  }): Promise<boolean>;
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

  async list(props: {
    workspaceId: string;
    connectionId: string;
  }): Promise<FollowableWork[]> {
    return this.database.inWorkspace(props.workspaceId, (tx) =>
      this.followedOn(tx, props.connectionId),
    );
  }

  async keysOf(props: { connectionId: string }): Promise<string[]> {
    const followed = await this.followedOn(
      this.database.system,
      props.connectionId,
    );
    return followed.map(({ key }) => key);
  }

  async follow(props: {
    workspaceId: string;
    connectionId: string;
    work: FollowableWork;
  }): Promise<void> {
    const { work } = props;
    await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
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
        }),
    );
  }

  async unfollow(props: {
    workspaceId: string;
    connectionId: string;
    key: string;
  }): Promise<boolean> {
    const removed = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .delete(connectionJiraFollowTable)
        .where(
          and(
            eq(connectionJiraFollowTable.connectionId, props.connectionId),
            eq(connectionJiraFollowTable.issueKey, props.key),
          ),
        )
        .returning({ key: connectionJiraFollowTable.issueKey }),
    );
    return removed.length > 0;
  }

  private followedOn(
    executor: DatabaseExecutor,
    connectionId: string,
  ): Promise<FollowableWork[]> {
    return executor
      .select({
        key: connectionJiraFollowTable.issueKey,
        summary: connectionJiraFollowTable.summary,
        kind: connectionJiraFollowTable.kind,
      })
      .from(connectionJiraFollowTable)
      .where(eq(connectionJiraFollowTable.connectionId, connectionId))
      .orderBy(
        asc(connectionJiraFollowTable.createdAt),
        asc(connectionJiraFollowTable.issueKey),
      );
  }
}
