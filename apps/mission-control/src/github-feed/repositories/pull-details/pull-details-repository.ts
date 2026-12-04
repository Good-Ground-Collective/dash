import { and, desc, eq, isNotNull, or, sql } from 'drizzle-orm';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import type { PullRequestTarget } from '#src/github-feed/contracts/pull-details/pull-request-target.ts';
import type { ReviewTarget } from '#src/github-feed/contracts/pull-reviews/review-target.ts';
import {
  githubPullRequestTable,
  githubRepoTable,
} from '#src/github-feed/repositories/github-records/github-records-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

export interface PullDetailsRepository {
  /** Where pull request `nodeId` is read, through the unsuspended connection `connectedBy` made that reaches it: an owned one when there is one, otherwise a guest one. `null` when none does. */
  pullRequestFor(props: {
    connectedBy: string;
    nodeId: string;
  }): Promise<PullRequestTarget | null>;
}

export interface ReviewTargetRepository {
  /** The pull request `pullRequestFor` finds, with the author and state it had when last synced. */
  reviewTargetFor(props: {
    connectedBy: string;
    nodeId: string;
  }): Promise<ReviewTarget | null>;
}

export class DrizzlePullDetailsRepository
  implements PullDetailsRepository, ReviewTargetRepository
{
  private readonly database: Database;

  constructor(props: { database: Database }) {
    this.database = props.database;
  }

  async pullRequestFor(props: {
    connectedBy: string;
    nodeId: string;
  }): Promise<PullRequestTarget | null> {
    const [found] = await this.database.orm
      .select({
        connectionId: connectionTable.id,
        kind: connectionTable.kind,
        installationId: connectionTable.installationId,
        repository: githubRepoTable.fullName,
        number: githubPullRequestTable.number,
        title: githubPullRequestTable.title,
        headSha: githubPullRequestTable.headSha,
      })
      .from(githubPullRequestTable)
      .innerJoin(
        connectionTable,
        eq(githubPullRequestTable.connectionId, connectionTable.id),
      )
      .innerJoin(
        githubRepoTable,
        and(
          eq(githubRepoTable.connectionId, githubPullRequestTable.connectionId),
          eq(githubRepoTable.nodeId, githubPullRequestTable.repositoryNodeId),
        ),
      )
      .where(DrizzlePullDetailsRepository.reachableBy(props))
      .orderBy(...DrizzlePullDetailsRepository.ownedFirst())
      .limit(1);
    return found ?? null;
  }

  async reviewTargetFor(props: {
    connectedBy: string;
    nodeId: string;
  }): Promise<ReviewTarget | null> {
    const [found] = await this.database.orm
      .select({
        connectionId: connectionTable.id,
        kind: connectionTable.kind,
        installationId: connectionTable.installationId,
        repository: githubRepoTable.fullName,
        number: githubPullRequestTable.number,
        title: githubPullRequestTable.title,
        nodeId: githubPullRequestTable.nodeId,
        headSha: githubPullRequestTable.headSha,
        author: githubPullRequestTable.author,
        state: githubPullRequestTable.state,
      })
      .from(githubPullRequestTable)
      .innerJoin(
        connectionTable,
        eq(githubPullRequestTable.connectionId, connectionTable.id),
      )
      .innerJoin(
        githubRepoTable,
        and(
          eq(githubRepoTable.connectionId, githubPullRequestTable.connectionId),
          eq(githubRepoTable.nodeId, githubPullRequestTable.repositoryNodeId),
        ),
      )
      .where(DrizzlePullDetailsRepository.reachableBy(props))
      .orderBy(...DrizzlePullDetailsRepository.ownedFirst())
      .limit(1);
    return found ?? null;
  }

  private static reachableBy(props: { connectedBy: string; nodeId: string }) {
    return and(
      eq(githubPullRequestTable.nodeId, props.nodeId),
      eq(connectionTable.provider, 'github'),
      eq(connectionTable.connectedBy, props.connectedBy),
      eq(connectionTable.suspended, false),
      or(
        eq(connectionTable.kind, 'guest'),
        isNotNull(connectionTable.installationId),
      ),
    );
  }

  private static ownedFirst() {
    return [
      sql`case when ${connectionTable.kind} = 'owned' then 0 else 1 end`,
      desc(githubPullRequestTable.syncedAt),
    ] as const;
  }
}
