import { and, eq } from 'drizzle-orm';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import type { CheckJobTarget } from '#src/github-feed/contracts/check-job-target.ts';
import { githubCheckTable } from '#src/github-feed/repositories/github-records/github-check-records-table.ts';
import {
  githubPullRequestTable,
  githubRepoTable,
} from '#src/github-feed/repositories/github-records/github-records-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

export interface CheckJobRepository {
  /** Where Actions job `jobId` runs, when a stored check run of an unsuspended owned connection of the workspace is that job. `null` for any other job. */
  checkJobFor(props: {
    workspaceId: string;
    jobId: number;
  }): Promise<CheckJobTarget | null>;
}

export class DrizzleCheckJobRepository implements CheckJobRepository {
  private readonly database: Database;

  constructor(props: { database: Database }) {
    this.database = props.database;
  }

  async checkJobFor(props: {
    workspaceId: string;
    jobId: number;
  }): Promise<CheckJobTarget | null> {
    const [found] = await this.database.orm
      .select({
        connectionId: connectionTable.id,
        installationId: connectionTable.installationId,
        subjectNodeId: githubCheckTable.subjectNodeId,
        subjectKind: githubCheckTable.subjectKind,
      })
      .from(githubCheckTable)
      .innerJoin(
        connectionTable,
        eq(githubCheckTable.connectionId, connectionTable.id),
      )
      .where(
        and(
          eq(githubCheckTable.jobId, props.jobId),
          eq(connectionTable.provider, 'github'),
          eq(connectionTable.kind, 'owned'),
          eq(connectionTable.suspended, false),
          eq(connectionTable.workspaceId, props.workspaceId),
        ),
      )
      .limit(1);
    if (found === undefined || found.installationId === null) {
      return null;
    }

    const repository = await this.repositoryOfCheck({
      connectionId: found.connectionId,
      subjectNodeId: found.subjectNodeId,
      subjectKind: found.subjectKind,
    });
    return repository === null
      ? null
      : {
          connectionId: found.connectionId,
          installationId: found.installationId,
          repository,
        };
  }

  private async repositoryOfCheck(props: {
    connectionId: string;
    subjectNodeId: string;
    subjectKind: 'default_branch' | 'pull_request';
  }): Promise<string | null> {
    const orm = this.database.orm;
    const [pullRequest] =
      props.subjectKind === 'pull_request'
        ? await orm
            .select({
              repositoryNodeId: githubPullRequestTable.repositoryNodeId,
            })
            .from(githubPullRequestTable)
            .where(
              and(
                eq(githubPullRequestTable.connectionId, props.connectionId),
                eq(githubPullRequestTable.nodeId, props.subjectNodeId),
              ),
            )
            .limit(1)
        : [{ repositoryNodeId: props.subjectNodeId }];
    if (pullRequest === undefined) {
      return null;
    }

    const [repository] = await orm
      .select({ fullName: githubRepoTable.fullName })
      .from(githubRepoTable)
      .where(
        and(
          eq(githubRepoTable.connectionId, props.connectionId),
          eq(githubRepoTable.nodeId, pullRequest.repositoryNodeId),
        ),
      )
      .limit(1);
    return repository?.fullName ?? null;
  }
}
