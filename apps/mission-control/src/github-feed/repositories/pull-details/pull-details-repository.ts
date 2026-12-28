import { and, desc, eq, exists, isNotNull, or, sql } from 'drizzle-orm';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import type { PullRequestTarget } from '#src/github-feed/contracts/pull-details/pull-request-target.ts';
import type { ReviewTarget } from '#src/github-feed/contracts/pull-reviews/review-target.ts';
import {
  githubPullRequestTable,
  githubRepoTable,
} from '#src/github-feed/repositories/github-records/github-records-table.ts';
import type {
  Database,
  DatabaseExecutor,
} from '#src/platform/services/database/database.ts';
import { workspaceMemberTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

export interface PullDetailsRepository {
  /** Where `userId` reads pull request `nodeId`, through an unsuspended connection of the workspace that reaches it. A connection the person made comes before anyone else's, then an owned one before a guest one, then the one synced last. A guest connection belongs to the workspace, so it keeps serving members who open a pull request after its maker has left. `skipsDepartedGuests` passes over such a connection, for a read that runs in the background. `null` when none does. */
  pullRequestFor(props: {
    workspaceId: string;
    userId: string;
    nodeId: string;
    skipsDepartedGuests?: boolean;
  }): Promise<PullRequestTarget | null>;
}

export interface ReviewTargetRepository {
  /** As `pullRequestFor`, for a review, with the author and state the pull request had when last synced. */
  reviewTargetFor(props: {
    workspaceId: string;
    userId: string;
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
    workspaceId: string;
    userId: string;
    nodeId: string;
    skipsDepartedGuests?: boolean;
  }): Promise<PullRequestTarget | null> {
    const [found] = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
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
            eq(
              githubRepoTable.connectionId,
              githubPullRequestTable.connectionId,
            ),
            eq(githubRepoTable.nodeId, githubPullRequestTable.repositoryNodeId),
          ),
        )
        .where(
          and(
            DrizzlePullDetailsRepository.reachableBy(props),
            props.skipsDepartedGuests
              ? this.ownedOrMadeByAMember(tx)
              : undefined,
          ),
        )
        .orderBy(...DrizzlePullDetailsRepository.preferredBy(props.userId))
        .limit(1),
    );
    return found ?? null;
  }

  async reviewTargetFor(props: {
    workspaceId: string;
    userId: string;
    nodeId: string;
  }): Promise<ReviewTarget | null> {
    const [found] = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select({
          connectionId: connectionTable.id,
          kind: connectionTable.kind,
          installationId: connectionTable.installationId,
          repository: githubRepoTable.fullName,
          number: githubPullRequestTable.number,
          title: githubPullRequestTable.title,
          nodeId: githubPullRequestTable.nodeId,
          connectedBy: connectionTable.connectedBy,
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
            eq(
              githubRepoTable.connectionId,
              githubPullRequestTable.connectionId,
            ),
            eq(githubRepoTable.nodeId, githubPullRequestTable.repositoryNodeId),
          ),
        )
        .where(DrizzlePullDetailsRepository.reachableBy(props))
        .orderBy(...DrizzlePullDetailsRepository.preferredBy(props.userId))
        .limit(1),
    );
    return found ?? null;
  }

  /** Matches owned connections, read with the app's credentials, and the guest connections whose maker is still in the connection's workspace. */
  private ownedOrMadeByAMember(executor: DatabaseExecutor) {
    const maker = executor
      .select({ userId: workspaceMemberTable.userId })
      .from(workspaceMemberTable)
      .where(
        and(
          eq(workspaceMemberTable.workspaceId, connectionTable.workspaceId),
          eq(workspaceMemberTable.userId, connectionTable.connectedBy),
        ),
      );
    return or(eq(connectionTable.kind, 'owned'), exists(maker));
  }

  private static reachableBy(props: { workspaceId: string; nodeId: string }) {
    return and(
      eq(githubPullRequestTable.nodeId, props.nodeId),
      eq(connectionTable.provider, 'github'),
      eq(connectionTable.workspaceId, props.workspaceId),
      eq(connectionTable.suspended, false),
      or(
        eq(connectionTable.kind, 'guest'),
        isNotNull(connectionTable.installationId),
      ),
    );
  }

  private static preferredBy(userId: string) {
    return [
      sql`case when ${connectionTable.connectedBy} = ${userId} then 0 else 1 end`,
      sql`case when ${connectionTable.kind} = 'owned' then 0 else 1 end`,
      desc(githubPullRequestTable.syncedAt),
    ] as const;
  }
}
