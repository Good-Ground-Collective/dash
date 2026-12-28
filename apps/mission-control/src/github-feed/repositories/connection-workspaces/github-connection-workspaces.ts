import { and, eq } from 'drizzle-orm';
import { z } from 'zod';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import { githubPullRequestTable } from '#src/github-feed/repositories/github-records/github-records-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const connectionWorkspacesPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** Which workspace a GitHub connection belongs to, which gates its per-connection lists, such as its review bots and its ticket links, and what a workspace holds through its connections. */
export interface GithubConnectionWorkspaces {
  /** Whether the GitHub connection is one of the workspace's, whether it is an installation or a guest token. */
  inWorkspace(props: {
    connectionId: string;
    workspaceId: string;
  }): Promise<boolean>;
  /** Whether any GitHub connection of the workspace holds the pull request, suspended or not, as the feed lists it. */
  holdsPullRequest(props: {
    workspaceId: string;
    nodeId: string;
  }): Promise<boolean>;
}

export class DrizzleGithubConnectionWorkspaces implements GithubConnectionWorkspaces {
  private readonly database: Database;

  constructor(props: z.input<typeof connectionWorkspacesPropsSchema>) {
    this.database = connectionWorkspacesPropsSchema.parse(props).database;
  }

  async inWorkspace(props: {
    connectionId: string;
    workspaceId: string;
  }): Promise<boolean> {
    const rows = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select({ id: connectionTable.id })
        .from(connectionTable)
        .where(
          and(
            eq(connectionTable.id, props.connectionId),
            eq(connectionTable.provider, 'github'),
            eq(connectionTable.workspaceId, props.workspaceId),
          ),
        ),
    );
    return rows.length > 0;
  }

  async holdsPullRequest(props: {
    workspaceId: string;
    nodeId: string;
  }): Promise<boolean> {
    const holders = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select({ connectionId: connectionTable.id })
        .from(githubPullRequestTable)
        .innerJoin(
          connectionTable,
          eq(githubPullRequestTable.connectionId, connectionTable.id),
        )
        .where(
          and(
            eq(githubPullRequestTable.nodeId, props.nodeId),
            eq(connectionTable.provider, 'github'),
            eq(connectionTable.workspaceId, props.workspaceId),
          ),
        )
        .limit(1),
    );
    return holders.length > 0;
  }
}
