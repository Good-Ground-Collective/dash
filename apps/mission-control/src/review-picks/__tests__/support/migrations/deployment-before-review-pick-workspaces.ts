import { z } from 'zod';

import { DatabaseBeforeMigration } from '#src/platform/__tests__/support/database-before-migration.ts';
import { MigrationsFolder } from '#src/platform/__tests__/support/migrations-folder.ts';
import type { PostgresDatabase } from '#src/platform/services/database/database.ts';

export const ada = 'f0000000-0000-4000-8000-0000000000a1';
export const grace = 'f0000000-0000-4000-8000-0000000000a2';
export const linus = 'f0000000-0000-4000-8000-0000000000a3';
export const first = 'f0000000-0000-4000-8000-00000000000a';
export const second = 'f0000000-0000-4000-8000-00000000000b';

const deploymentPropsSchema = z.object({
  database: z.custom<PostgresDatabase>(),
});

/** A database migrated to the step before review picks had a workspace, holding people and whatever a test stores. */
export class DeploymentBeforeReviewPickWorkspaces {
  readonly database: PostgresDatabase;

  private constructor(props: z.input<typeof deploymentPropsSchema>) {
    this.database = deploymentPropsSchema.parse(props).database;
  }

  async rows(query: string): Promise<unknown[]> {
    const result = await this.database.system.execute(query);
    return result.rows;
  }

  async upgrade(): Promise<void> {
    await this.database.migrate({ migrationsFolder: MigrationsFolder.path() });
  }

  /** A workspace with its members and one connection for each entry of `pulls`, holding those pull requests. */
  async workspace(props: {
    id: string;
    members: readonly string[];
    pulls: readonly (readonly string[])[];
  }): Promise<void> {
    await this.run([
      `insert into workspace (id, name) values ('${props.id}', 'Team')`,
      ...props.members.map(
        (userId) =>
          `insert into workspace_member (workspace_id, user_id, role) values ('${props.id}', '${userId}', 'member')`,
      ),
    ]);
    for (const nodeIds of props.pulls) {
      await this.connection(props.id, nodeIds);
    }
  }

  async sets(nodeIds: readonly string[]): Promise<void> {
    await this.run(
      nodeIds.map(
        (nodeId) =>
          `insert into review_pick_set (pull_request_node_id, head_sha, status, picks, truncated, picked_at) values ('${nodeId}', 'abc', 'empty', '[]', false, '2026-01-01')`,
      ),
    );
  }

  async triggers(
    triggers: readonly (readonly [userId: string, nodeId: string])[],
  ): Promise<void> {
    await this.run(
      triggers.map(
        ([userId, nodeId]) =>
          `insert into review_pick_trigger (user_id, pull_request_node_id, first_requested_at) values ('${userId}', '${nodeId}', '2026-01-02T00:00:00Z')`,
      ),
    );
  }

  private async connection(
    workspaceId: string,
    nodeIds: readonly string[],
  ): Promise<void> {
    const id = crypto.randomUUID();
    await this.run([
      `insert into connection (id, workspace_id, provider, kind, installation_id, account_external_id, account_login, account_kind, account_url, settings_url, repository_selection, connected_by) values ('${id}', '${workspaceId}', 'github', 'owned', '${id}', '${id}', 'acme', 'organization', 'https://github.com/acme', 'https://github.com/settings', 'all', '${ada}')`,
      ...nodeIds.map(
        (nodeId) =>
          `insert into github_pull_request (connection_id, node_id, repository_node_id, number, title, url, state, draft, mergeable, head_ref, head_sha, created_at, updated_at, synced_at) values ('${id}', '${nodeId}', 'R_1', 1, 'Tidy', 'https://github.com/acme/app/pull/1', 'open', false, 'unknown', 'tidy', 'abc', now(), now(), now())`,
      ),
    ]);
  }

  private async run(statements: readonly string[]): Promise<void> {
    for (const statement of statements) {
      await this.database.system.execute(statement);
    }
  }

  static async create(props: {
    serverUrl: string;
    name: string;
  }): Promise<DeploymentBeforeReviewPickWorkspaces> {
    const database = await DatabaseBeforeMigration.create({
      ...props,
      migration: 'review_pick_workspaces',
    });
    const deployment = new DeploymentBeforeReviewPickWorkspaces({ database });

    await deployment.run([
      `insert into "user" (id, name, email, kind) values ('${ada}', 'Ada', 'ada@example.com', 'user'), ('${grace}', 'Grace', 'grace@example.com', 'user'), ('${linus}', 'Linus', 'linus@example.com', 'user')`,
    ]);
    return deployment;
  }
}
