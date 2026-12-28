import type { FollowableProject } from '@dash/integrations-core';
import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';

import { connectionGithubProjectFollowTable } from '#src/connections/repositories/github-project-follows/github-project-follows-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

/** The node ids of the GitHub Projects followed on a connection, for the tracker that reads them. */
export interface GithubProjectFollowReader {
  /** Empty when the connection follows nothing. */
  idsOf(props: {
    workspaceId: string;
    connectionId: string;
  }): Promise<string[]>;
}

/** The GitHub Projects followed on one connection, by node id. */
export interface GithubProjectFollowRepository extends GithubProjectFollowReader {
  /** What was followed on the connection, in the order it was followed. */
  list(props: {
    workspaceId: string;
    connectionId: string;
  }): Promise<FollowableProject[]>;
  /** Follows the Project, or refreshes its number, title and owner when it is already followed. */
  follow(props: {
    workspaceId: string;
    connectionId: string;
    project: FollowableProject;
  }): Promise<void>;
  /** Stops following the Project. False when it wasn't followed. */
  unfollow(props: {
    workspaceId: string;
    connectionId: string;
    projectId: string;
  }): Promise<boolean>;
}

const drizzleGithubProjectFollowRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export class DrizzleGithubProjectFollowRepository implements GithubProjectFollowRepository {
  private readonly database: Database;

  constructor(
    props: z.input<typeof drizzleGithubProjectFollowRepositoryPropsSchema>,
  ) {
    this.database =
      drizzleGithubProjectFollowRepositoryPropsSchema.parse(props).database;
  }

  async list(props: {
    workspaceId: string;
    connectionId: string;
  }): Promise<FollowableProject[]> {
    return this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select({
          id: connectionGithubProjectFollowTable.projectId,
          number: connectionGithubProjectFollowTable.number,
          title: connectionGithubProjectFollowTable.title,
          owner: connectionGithubProjectFollowTable.owner,
        })
        .from(connectionGithubProjectFollowTable)
        .where(
          eq(
            connectionGithubProjectFollowTable.connectionId,
            props.connectionId,
          ),
        )
        .orderBy(
          asc(connectionGithubProjectFollowTable.createdAt),
          asc(connectionGithubProjectFollowTable.projectId),
        ),
    );
  }

  async idsOf(props: {
    workspaceId: string;
    connectionId: string;
  }): Promise<string[]> {
    return (await this.list(props)).map(({ id }) => id);
  }

  async follow(props: {
    workspaceId: string;
    connectionId: string;
    project: FollowableProject;
  }): Promise<void> {
    const { project } = props;
    await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .insert(connectionGithubProjectFollowTable)
        .values({
          connectionId: props.connectionId,
          projectId: project.id,
          number: project.number,
          title: project.title,
          owner: project.owner,
        })
        .onConflictDoUpdate({
          target: [
            connectionGithubProjectFollowTable.connectionId,
            connectionGithubProjectFollowTable.projectId,
          ],
          set: {
            number: project.number,
            title: project.title,
            owner: project.owner,
          },
        }),
    );
  }

  async unfollow(props: {
    workspaceId: string;
    connectionId: string;
    projectId: string;
  }): Promise<boolean> {
    const removed = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .delete(connectionGithubProjectFollowTable)
        .where(
          and(
            eq(
              connectionGithubProjectFollowTable.connectionId,
              props.connectionId,
            ),
            eq(connectionGithubProjectFollowTable.projectId, props.projectId),
          ),
        )
        .returning({ id: connectionGithubProjectFollowTable.projectId }),
    );
    return removed.length > 0;
  }
}
