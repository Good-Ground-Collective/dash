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
  githubCheckRollupTable,
  githubCheckTable,
  githubIssueTable,
  githubPullRequestTable,
  githubReleaseTable,
  githubRepoTable,
  githubReviewRequestTable,
  githubSyncTable,
  githubWorkflowRunTable,
} from '#src/github-feed/repositories/github-records/github-records-table.ts';
import { GithubRecordRows } from '#src/github-feed/repositories/github-records/github-record-rows.ts';
import type { Database } from '#src/platform/services/database/database.ts';

/** A GitHub connection a person made, how its reads went, and what the last good one found. */
export interface ConnectionRecords {
  connectionId: string;
  kind: ConnectionKind;
  accountLogin: string;
  accountKind: GithubAccountKind;
  viewerLogin: string | null;
  lastSyncedAt: string | null;
  lastError: string | null;
  truncated: boolean | null;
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
  /** Every GitHub connection `connectedBy` made, owned or guest, with its stored records. */
  recordsFor(props: { connectedBy: string }): Promise<ConnectionRecords[]>;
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
    const rows = await this.database.orm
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
    const rows = await this.database.orm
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

  async recordsFor(props: {
    connectedBy: string;
  }): Promise<ConnectionRecords[]> {
    const connections = await this.database.orm
      .select({ connection: connectionTable, sync: githubSyncTable })
      .from(connectionTable)
      .leftJoin(
        githubSyncTable,
        eq(githubSyncTable.connectionId, connectionTable.id),
      )
      .where(
        and(
          eq(connectionTable.provider, 'github'),
          eq(connectionTable.connectedBy, props.connectedBy),
        ),
      )
      .orderBy(asc(connectionTable.accountLogin));
    const records = await this.recordsByConnection(
      connections.map(({ connection }) => connection.id),
    );

    return connections.map(({ connection, sync }) => ({
      connectionId: connection.id,
      kind: connection.kind,
      accountLogin: connection.accountLogin,
      accountKind: connection.accountKind,
      viewerLogin: sync?.viewerLogin ?? null,
      lastSyncedAt: sync?.lastSyncedAt?.toISOString() ?? null,
      lastError: sync?.lastError ?? null,
      truncated: sync?.truncated ?? null,
      records:
        records.get(connection.id) ?? DrizzleGithubRecordReader.noRecords(),
    }));
  }

  private async failingRepositories(
    ids: readonly string[],
  ): Promise<Map<string, string[]>> {
    const failing = new Map<string, string[]>();
    if (ids.length === 0) {
      return failing;
    }
    const rows = await this.database.orm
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

  private async recordsByConnection(
    ids: readonly string[],
  ): Promise<Map<string, GithubRecords>> {
    if (ids.length === 0) {
      return new Map();
    }
    const rows = await this.rowsWithin(ids);
    const of = <T extends { connectionId: string }>(
      table: readonly T[],
      id: string,
    ) => table.filter((row) => row.connectionId === id);

    return new Map(
      ids.map((id) => [
        id,
        {
          repositories: of(rows.repositories, id).map(
            GithubRecordRows.repository,
          ),
          pullRequests: of(rows.pullRequests, id).map(
            GithubRecordRows.pullRequest,
          ),
          releases: of(rows.releases, id).map(GithubRecordRows.release),
          reviewRequests: of(rows.reviewRequests, id).map(
            GithubRecordRows.reviewRequest,
          ),
          checkRollups: of(rows.checkRollups, id).map(
            GithubRecordRows.checkRollup,
          ),
          checks: of(rows.checks, id).map(GithubRecordRows.check),
          workflowRuns: of(rows.workflowRuns, id).map(
            GithubRecordRows.workflowRun,
          ),
          issues: of(rows.issues, id).map(GithubRecordRows.issue),
          assignments: of(rows.assignments, id).map(
            GithubRecordRows.assignment,
          ),
        },
      ]),
    );
  }

  private async rowsWithin(ids: readonly string[]) {
    const orm = this.database.orm;
    const within = [...ids];
    const [repositories, pullRequests, reviewRequests, checkRollups] =
      await Promise.all([
        orm
          .select()
          .from(githubRepoTable)
          .where(inArray(githubRepoTable.connectionId, within)),
        orm
          .select()
          .from(githubPullRequestTable)
          .where(inArray(githubPullRequestTable.connectionId, within)),
        orm
          .select()
          .from(githubReviewRequestTable)
          .where(inArray(githubReviewRequestTable.connectionId, within)),
        orm
          .select()
          .from(githubCheckRollupTable)
          .where(inArray(githubCheckRollupTable.connectionId, within)),
      ]);
    const [releases, workflowRuns, issues, assignments, checks] =
      await Promise.all([
        orm
          .select()
          .from(githubReleaseTable)
          .where(inArray(githubReleaseTable.connectionId, within)),
        orm
          .select()
          .from(githubWorkflowRunTable)
          .where(inArray(githubWorkflowRunTable.connectionId, within)),
        orm
          .select()
          .from(githubIssueTable)
          .where(inArray(githubIssueTable.connectionId, within)),
        orm
          .select()
          .from(githubAssignmentTable)
          .where(inArray(githubAssignmentTable.connectionId, within)),
        orm
          .select()
          .from(githubCheckTable)
          .where(inArray(githubCheckTable.connectionId, within)),
      ]);
    return {
      repositories,
      pullRequests,
      releases,
      reviewRequests,
      checkRollups,
      checks,
      workflowRuns,
      issues,
      assignments,
    };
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

  private static noRecords(): GithubRecords {
    return {
      repositories: [],
      pullRequests: [],
      releases: [],
      reviewRequests: [],
      checkRollups: [],
      checks: [],
      workflowRuns: [],
      issues: [],
      assignments: [],
    };
  }
}
