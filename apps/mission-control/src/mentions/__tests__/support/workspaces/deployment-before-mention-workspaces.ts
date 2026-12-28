import { z } from 'zod';

import { DatabaseBeforeMigration } from '#src/platform/__tests__/support/database-before-migration.ts';
import { MigrationsFolder } from '#src/platform/__tests__/support/migrations-folder.ts';
import type { PostgresDatabase } from '#src/platform/services/database/database.ts';

const person = 'f0000000-0000-4000-8000-000000000001';
const connection = 'f0000000-0000-4000-8000-000000000002';

const deploymentBeforeMentionWorkspacesPropsSchema = z.object({
  database: z.custom<PostgresDatabase>(),
});

/** A database migrated to the step before mentions had a workspace. */
export class DeploymentBeforeMentionWorkspaces {
  readonly database: PostgresDatabase;

  private constructor(
    props: z.input<typeof deploymentBeforeMentionWorkspacesPropsSchema>,
  ) {
    this.database =
      deploymentBeforeMentionWorkspacesPropsSchema.parse(props).database;
  }

  /** A `guest` connection in the workspace and a mention called `connected` read through it. */
  async addConnectedMention(props: { workspaceId: string }): Promise<void> {
    await this.database.system.execute(
      `insert into connection (id, workspace_id, provider, kind, account_external_id, account_login, account_kind, account_url, connected_by) values ('${connection}', '${props.workspaceId}', 'jira', 'guest', '1', 'acme', 'organization', 'https://example.com', '${person}')`,
    );
    await this.addMention({
      externalId: 'connected',
      connectionId: connection,
    });
  }

  async addMention(props: {
    externalId: string;
    connectionId: string | null;
  }): Promise<void> {
    const connectionId =
      props.connectionId === null ? 'null' : `'${props.connectionId}'`;
    await this.database.system.execute(
      `insert into mention (user_id, connection_id, provider, external_id, url, kind, author_handle, author_name, text, subject, mentioned_at) values ('${person}', ${connectionId}, 'jira', '${props.externalId}', 'https://example.com', 'comment', 'acct-grace', 'Grace', 'Ready?', 'DL-10', now())`,
    );
  }

  async upgrade(): Promise<void> {
    await this.database.migrate({ migrationsFolder: MigrationsFolder.path() });
  }

  async rows(query: string): Promise<unknown[]> {
    const result = await this.database.system.execute(query);
    return result.rows;
  }

  /** Each mention by the workspace it ended up in. */
  async mentions(): Promise<unknown[]> {
    return this.rows(
      'select external_id as "externalId", workspace_id as "workspaceId" from mention order by external_id',
    );
  }

  static async open(props: {
    serverUrl: string;
    name: string;
    workspaces: readonly { id: string; createdAt: string }[];
  }): Promise<DeploymentBeforeMentionWorkspaces> {
    const deployment = new DeploymentBeforeMentionWorkspaces({
      database: await DatabaseBeforeMigration.create({
        ...props,
        migration: 'mention_workspaces',
      }),
    });
    await deployment.database.system.execute(
      `insert into "user" (id, name, email, kind) values ('${person}', 'Ada', 'ada@example.com', 'user')`,
    );
    for (const { id, createdAt } of props.workspaces) {
      await deployment.database.system.execute(
        `insert into workspace (id, name, created_at) values ('${id}', 'Team', '${createdAt}')`,
      );
    }
    return deployment;
  }
}
