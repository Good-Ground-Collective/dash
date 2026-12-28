import { and, asc, eq, inArray, lt, type SQL, sql } from 'drizzle-orm';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import type {
  ConnectionKind,
  GithubAccountKind,
  GithubRecords,
} from '#src/github-feed/contracts/github-records.ts';
import type { GithubSyncTarget } from '#src/github-feed/contracts/github-source.ts';
import {
  githubAssignmentTable,
  githubPullRequestTable,
  githubRepoTable,
  githubSyncTable,
} from '#src/github-feed/repositories/github-records/github-records-table.ts';
import { GithubRecordsByConnection } from '#src/github-feed/repositories/github-records/github-records-by-connection.ts';
import type {
  Database,
  DatabaseExecutor,
} from '#src/platform/services/database/database.ts';

/** A workspace's GitHub connection, who made it, how its reads went, and what the last good one found. */
export interface ConnectionRecords {
  connectionId: string;
  kind: ConnectionKind;
  accountLogin: string;
  accountKind: GithubAccountKind;
  connectedBy: string | null;
  viewerLogin: string | null;
  lastSyncedAt: string | null;
  lastError: string | null;
  truncated: boolean | null;
  defaultBranchNotice: string | null;
  records: GithubRecords;
}

export interface GithubRecordReader {
  /** GitHub connections to read, least recently tried first, so a capped run still reaches every one in turn. Each carries the repositories whose default branch its last read found failing. */
  syncTargets(props: {
    connectionId?: string;
    connectedBy?: string;
    kinds: readonly ConnectionKind[];
    limit: number;
  }): Promise<GithubSyncTarget[]>;
  /** Unsuspended connections whose last good read finished before `before`, oldest first, up to `limit`. One never read successfully has no such time and is not listed. */
  staleSyncs(props: {
    before: Date;
    kinds: readonly ConnectionKind[];
    limit: number;
  }): Promise<{ connectionId: string; lastSyncedAt: Date }[]>;
  /** The node ids of the open pull requests the connection's last read found its viewer asked to review, directly or through a team, in node id order. */
  reviewRequestedPullRequestIds(props: {
    workspaceId: string;
    connectionId: string;
  }): Promise<string[]>;
  /** Every GitHub connection of the workspace, owned or guest, with its stored records. */
  recordsFor(props: { workspaceId: string }): Promise<ConnectionRecords[]>;
}

export class DrizzleGithubRecordReader implements GithubRecordReader {
  private readonly database: Database;

  constructor(props: { database: Database }) {
    this.database = props.database;
  }

  async syncTargets(props: {
    connectionId?: string;
    connectedBy?: string;
    kinds: readonly ConnectionKind[];
    limit: number;
  }): Promise<GithubSyncTarget[]> {
    const rows = await this.database.system
      .select({ connection: connectionTable, sync: githubSyncTable })
      .from(connectionTable)
      .leftJoin(
        githubSyncTable,
        eq(githubSyncTable.connectionId, connectionTable.id),
      )
      .where(and(...DrizzleGithubRecordReader.connectionFilter(props)))
      .orderBy(sql`${githubSyncTable.lastAttemptedAt} asc nulls first`)
      .limit(props.limit);
    const failing = await this.failingRepositories(
      rows.map(({ connection }) => connection.id),
    );
    return rows.map(({ connection, sync }) => ({
      connectionId: connection.id,
      kind: connection.kind,
      installationId: connection.installationId,
      account: { login: connection.accountLogin, kind: connection.accountKind },
      connectedBy: connection.connectedBy,
      workspaceId: connection.workspaceId,
      suspended: connection.suspended,
      rateLimitedUntil: sync?.rateLimitedUntil ?? null,
      failingRepositories: failing.get(connection.id) ?? [],
    }));
  }

  async staleSyncs(props: {
    before: Date;
    kinds: readonly ConnectionKind[];
    limit: number;
  }): Promise<{ connectionId: string; lastSyncedAt: Date }[]> {
    const rows = await this.database.system
      .select({
        connectionId: githubSyncTable.connectionId,
        lastSyncedAt: githubSyncTable.lastSyncedAt,
      })
      .from(githubSyncTable)
      .innerJoin(
        connectionTable,
        eq(githubSyncTable.connectionId, connectionTable.id),
      )
      .where(
        and(
          ...DrizzleGithubRecordReader.connectionFilter(props),
          eq(connectionTable.suspended, false),
          lt(githubSyncTable.lastSyncedAt, props.before),
        ),
      )
      .orderBy(asc(githubSyncTable.lastSyncedAt))
      .limit(props.limit);
    return rows.flatMap(({ connectionId, lastSyncedAt }) =>
      lastSyncedAt === null ? [] : [{ connectionId, lastSyncedAt }],
    );
  }

  async reviewRequestedPullRequestIds(props: {
    workspaceId: string;
    connectionId: string;
  }): Promise<string[]> {
    const rows = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select({ nodeId: githubPullRequestTable.nodeId })
        .from(githubAssignmentTable)
        .innerJoin(
          githubPullRequestTable,
          and(
            eq(
              githubPullRequestTable.connectionId,
              githubAssignmentTable.connectionId,
            ),
            eq(
              githubPullRequestTable.nodeId,
              githubAssignmentTable.subjectNodeId,
            ),
          ),
        )
        .where(
          and(
            eq(githubAssignmentTable.connectionId, props.connectionId),
            eq(githubAssignmentTable.subjectKind, 'pull_request'),
            eq(githubAssignmentTable.role, 'review_requested'),
            eq(githubPullRequestTable.state, 'open'),
          ),
        )
        .orderBy(asc(githubPullRequestTable.nodeId)),
    );
    return rows.map(({ nodeId }) => nodeId);
  }

  async recordsFor(props: {
    workspaceId: string;
  }): Promise<ConnectionRecords[]> {
    return this.database.inWorkspace(props.workspaceId, (tx) =>
      this.workspaceRecords(tx, props.workspaceId),
    );
  }

  private async workspaceRecords(
    executor: DatabaseExecutor,
    workspaceId: string,
  ): Promise<ConnectionRecords[]> {
    const connections = await executor
      .select({ connection: connectionTable, sync: githubSyncTable })
      .from(connectionTable)
      .leftJoin(
        githubSyncTable,
        eq(githubSyncTable.connectionId, connectionTable.id),
      )
      .where(
        and(
          eq(connectionTable.provider, 'github'),
          eq(connectionTable.workspaceId, workspaceId),
        ),
      )
      .orderBy(asc(connectionTable.accountLogin), asc(connectionTable.id));
    const records = await GithubRecordsByConnection.within({
      executor,
      ids: connections.map(({ connection }) => connection.id),
    });

    return connections.map(({ connection, sync }) => ({
      connectionId: connection.id,
      kind: connection.kind,
      accountLogin: connection.accountLogin,
      accountKind: connection.accountKind,
      connectedBy: connection.connectedBy,
      viewerLogin: sync?.viewerLogin ?? null,
      lastSyncedAt: sync?.lastSyncedAt?.toISOString() ?? null,
      lastError: sync?.lastError ?? null,
      truncated: sync?.truncated ?? null,
      defaultBranchNotice: sync?.defaultBranchNotice ?? null,
      records: records.get(connection.id) ?? GithubRecordsByConnection.none(),
    }));
  }

  private async failingRepositories(
    ids: readonly string[],
  ): Promise<Map<string, string[]>> {
    const failing = new Map<string, string[]>();
    if (ids.length === 0) {
      return failing;
    }
    const rows = await this.database.system
      .select({
        connectionId: githubRepoTable.connectionId,
        fullName: githubRepoTable.fullName,
      })
      .from(githubRepoTable)
      .where(
        and(
          inArray(githubRepoTable.connectionId, [...ids]),
          eq(githubRepoTable.defaultBranchState, 'failure'),
          eq(githubRepoTable.archived, false),
        ),
      )
      .orderBy(asc(githubRepoTable.fullName));
    for (const { connectionId, fullName } of rows) {
      failing.set(connectionId, [
        ...(failing.get(connectionId) ?? []),
        fullName,
      ]);
    }
    return failing;
  }

  private static connectionFilter(props: {
    connectionId?: string;
    connectedBy?: string;
    kinds: readonly ConnectionKind[];
  }): SQL[] {
    return [
      eq(connectionTable.provider, 'github'),
      inArray(connectionTable.kind, [...props.kinds]),
      ...(props.connectionId === undefined
        ? []
        : [eq(connectionTable.id, props.connectionId)]),
      ...(props.connectedBy === undefined
        ? []
        : [eq(connectionTable.connectedBy, props.connectedBy)]),
    ];
  }
}
