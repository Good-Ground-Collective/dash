import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';

import {
  connectionRepositoryTable,
  connectionTable,
} from '#src/connections/repositories/connections/connections-table.ts';
import { connectionGithubProjectFollowTable } from '#src/connections/repositories/github-project-follows/github-project-follows-table.ts';
import { connectionJiraCredentialTable } from '#src/connections/repositories/jira-sites/jira-sites-table.ts';
import type { TrackerScope } from '#src/objectives/definitions/tracker-scopes/tracker-scopes.ts';
import type {
  Database,
  DatabaseExecutor,
} from '#src/platform/services/database/database.ts';

/** What a workspace's connections cover of one GitHub organization or Jira space. */
export interface TrackerScopeCoverage {
  /** The organization's login as GitHub spells it, or the space's key. */
  title: string;
  projectCount: number;
  repositoryCount: number;
  /** The connections that follow a Project of the organization, or that are on the space's site. */
  connectionIds: string[];
}

export interface TrackerScopeCatalog {
  /** Answers by scope key, one entry for each of `scopes`. */
  describe(props: {
    workspaceId: string;
    scopes: readonly TrackerScope[];
  }): Promise<ReadonlyMap<string, TrackerScopeCoverage>>;
}

interface Owned {
  connectionId: string;
  id: string;
  owner: string;
}

const drizzleTrackerScopeCatalogPropsSchema = z.object({
  database: z.custom<Database>(),
});

export class DrizzleTrackerScopeCatalog implements TrackerScopeCatalog {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzleTrackerScopeCatalogPropsSchema>) {
    this.database = drizzleTrackerScopeCatalogPropsSchema.parse(props).database;
  }

  async describe(props: {
    workspaceId: string;
    scopes: readonly TrackerScope[];
  }): Promise<ReadonlyMap<string, TrackerScopeCoverage>> {
    const { projects, repositories, sites } = await this.database.inWorkspace(
      props.workspaceId,
      async (tx) => ({
        projects: await this.followedProjects(tx, props),
        repositories: await this.coveredRepositories(tx, props),
        sites: await this.jiraSites(tx, props),
      }),
    );

    return new Map(
      props.scopes.map((scope) => {
        if (scope.provider === 'jira') {
          const connectionIds = sites
            .filter(({ site }) => site.toLowerCase() === scope.site)
            .map(({ connectionId }) => connectionId);
          return [
            scope.key,
            {
              title: scope.spaceKey,
              projectCount: 0,
              repositoryCount: 0,
              connectionIds,
            },
          ];
        }

        const isOwned = ({ owner }: Owned) =>
          owner.toLowerCase() === scope.login;
        const owned = projects.filter(isOwned);
        const covered = repositories.filter(isOwned);
        return [
          scope.key,
          {
            title: owned[0]?.owner ?? covered[0]?.owner ?? scope.login,
            projectCount: new Set(owned.map(({ id }) => id)).size,
            repositoryCount: new Set(covered.map(({ id }) => id)).size,
            connectionIds: [
              ...new Set(owned.map(({ connectionId }) => connectionId)),
            ],
          },
        ];
      }),
    );
  }

  private async followedProjects(
    executor: DatabaseExecutor,
    props: { workspaceId: string },
  ): Promise<Owned[]> {
    const follows = connectionGithubProjectFollowTable;
    return executor
      .select({
        connectionId: follows.connectionId,
        id: follows.projectId,
        owner: follows.owner,
      })
      .from(follows)
      .innerJoin(connectionTable, eq(connectionTable.id, follows.connectionId))
      .where(eq(connectionTable.workspaceId, props.workspaceId))
      .orderBy(asc(follows.connectionId), asc(follows.projectId));
  }

  private async coveredRepositories(
    executor: DatabaseExecutor,
    props: { workspaceId: string },
  ): Promise<Owned[]> {
    const repositories = connectionRepositoryTable;
    const rows = await executor
      .select({
        connectionId: repositories.connectionId,
        id: repositories.externalId,
        fullName: repositories.fullName,
      })
      .from(repositories)
      .innerJoin(
        connectionTable,
        eq(connectionTable.id, repositories.connectionId),
      )
      .where(
        and(
          eq(connectionTable.workspaceId, props.workspaceId),
          eq(connectionTable.provider, 'github'),
        ),
      )
      .orderBy(asc(repositories.fullName));
    return rows.map(({ fullName, ...row }) => ({
      ...row,
      owner: fullName.split('/')[0] ?? '',
    }));
  }

  private async jiraSites(
    executor: DatabaseExecutor,
    props: { workspaceId: string },
  ): Promise<{ connectionId: string; site: string }[]> {
    const credential = connectionJiraCredentialTable;
    return executor
      .select({ connectionId: credential.connectionId, site: credential.site })
      .from(credential)
      .where(eq(credential.workspaceId, props.workspaceId))
      .orderBy(asc(credential.connectionId));
  }
}
