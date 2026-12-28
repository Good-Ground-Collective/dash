import { and, eq, inArray, isNotNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import { connectionGithubGuestCredentialTable } from '#src/connections/repositories/github-guests/github-guests-table.ts';
import { connectionJiraCredentialTable } from '#src/connections/repositories/jira-sites/jira-sites-table.ts';
import type { MentionTarget } from '#src/mentions/contracts/mention-target.ts';
import { MentionTargetRows } from '#src/mentions/repositories/mention-sync/mention-target-rows.ts';
import { mentionSyncTable } from '#src/mentions/repositories/mention-sync/mention-sync-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import { workspaceMemberTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

const drizzleMentionSyncRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export interface MentionSyncRepository {
  /** The connections of the given providers that hold credentials and a connecting person who is a member of the connection's workspace, least recently tried first so a capped run still reaches every one in turn. Only those providers count toward `limit`. */
  targets(props: {
    connectionId?: string;
    providers: readonly MentionTarget['provider'][];
    limit: number;
  }): Promise<MentionTarget[]>;
  /** Notes a read that worked. `syncedThrough` is the moment the next read starts from, or null to keep the one held. `truncated` is whether more matched than the read looked at. `windowStartedAt` is where the window of a read still being continued began, or null when the read completed. */
  recordSuccess(props: {
    workspaceId: string;
    connectionId: string;
    attemptedAt: Date;
    syncedThrough: Date | null;
    truncated: boolean;
    windowStartedAt: Date | null;
  }): Promise<void>;
  /** Notes that a connection was passed over without a read, so others take its place at the front of the order. */
  recordSkip(props: {
    workspaceId: string;
    connectionId: string;
    attemptedAt: Date;
  }): Promise<void>;
  /** Notes why a read failed. The next read starts where the last successful one did. */
  recordFailure(props: {
    workspaceId: string;
    connectionId: string;
    attemptedAt: Date;
    error: string;
  }): Promise<void>;
}

export class DrizzleMentionSyncRepository implements MentionSyncRepository {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzleMentionSyncRepositoryPropsSchema>) {
    this.database =
      drizzleMentionSyncRepositoryPropsSchema.parse(props).database;
  }

  async targets(props: {
    connectionId?: string;
    providers: readonly MentionTarget['provider'][];
    limit: number;
  }): Promise<MentionTarget[]> {
    const rows = await this.rows()
      .where(
        and(
          eq(connectionTable.kind, 'guest'),
          inArray(connectionTable.provider, [...props.providers]),
          isNotNull(connectionTable.connectedBy),
          or(
            isNotNull(connectionGithubGuestCredentialTable.connectionId),
            isNotNull(connectionJiraCredentialTable.connectionId),
          ),
          props.connectionId === undefined
            ? undefined
            : eq(connectionTable.id, props.connectionId),
        ),
      )
      .orderBy(sql`${mentionSyncTable.lastAttemptedAt} asc nulls first`)
      .limit(props.limit);

    return rows.flatMap((row) => MentionTargetRows.target(row));
  }

  async recordSuccess(props: {
    workspaceId: string;
    connectionId: string;
    attemptedAt: Date;
    syncedThrough: Date | null;
    truncated: boolean;
    windowStartedAt: Date | null;
  }): Promise<void> {
    const synced = {
      lastAttemptedAt: props.attemptedAt,
      lastError: null,
      truncated: props.truncated,
      windowStartedAt: props.windowStartedAt,
    };
    await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .insert(mentionSyncTable)
        .values({
          connectionId: props.connectionId,
          lastSyncedAt: props.syncedThrough,
          ...synced,
        })
        .onConflictDoUpdate({
          target: mentionSyncTable.connectionId,
          set:
            props.syncedThrough === null
              ? synced
              : { ...synced, lastSyncedAt: props.syncedThrough },
        }),
    );
  }

  async recordSkip(props: {
    workspaceId: string;
    connectionId: string;
    attemptedAt: Date;
  }): Promise<void> {
    await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .insert(mentionSyncTable)
        .values({
          connectionId: props.connectionId,
          lastAttemptedAt: props.attemptedAt,
        })
        .onConflictDoUpdate({
          target: mentionSyncTable.connectionId,
          set: { lastAttemptedAt: props.attemptedAt },
        }),
    );
  }

  async recordFailure(props: {
    workspaceId: string;
    connectionId: string;
    attemptedAt: Date;
    error: string;
  }): Promise<void> {
    const failed = {
      lastAttemptedAt: props.attemptedAt,
      lastError: props.error,
    };
    await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .insert(mentionSyncTable)
        .values({ connectionId: props.connectionId, ...failed })
        .onConflictDoUpdate({
          target: mentionSyncTable.connectionId,
          set: failed,
        }),
    );
  }

  private rows() {
    return this.database.system
      .select({
        connectionId: connectionTable.id,
        workspaceId: connectionTable.workspaceId,
        provider: connectionTable.provider,
        connectedBy: connectionTable.connectedBy,
        accountId: connectionTable.accountExternalId,
        viewerLogin: connectionGithubGuestCredentialTable.viewerLogin,
        jiraConnectionId: connectionJiraCredentialTable.connectionId,
        lastAttemptedAt: mentionSyncTable.lastAttemptedAt,
        lastSyncedAt: mentionSyncTable.lastSyncedAt,
        windowStartedAt: mentionSyncTable.windowStartedAt,
      })
      .from(connectionTable)
      .innerJoin(
        workspaceMemberTable,
        and(
          eq(workspaceMemberTable.userId, connectionTable.connectedBy),
          eq(workspaceMemberTable.workspaceId, connectionTable.workspaceId),
        ),
      )
      .leftJoin(
        connectionGithubGuestCredentialTable,
        eq(
          connectionGithubGuestCredentialTable.connectionId,
          connectionTable.id,
        ),
      )
      .leftJoin(
        connectionJiraCredentialTable,
        eq(connectionJiraCredentialTable.connectionId, connectionTable.id),
      )
      .leftJoin(
        mentionSyncTable,
        eq(mentionSyncTable.connectionId, connectionTable.id),
      );
  }
}
