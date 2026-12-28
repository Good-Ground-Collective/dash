import { z } from 'zod';

import { DatabaseBeforeMigration } from '#src/platform/__tests__/support/database-before-migration.ts';
import { MigrationsFolder } from '#src/platform/__tests__/support/migrations-folder.ts';
import type { PostgresDatabase } from '#src/platform/services/database/database.ts';

export const ada = 'f0000000-0000-4000-8000-0000000000a1';
export const grace = 'f0000000-0000-4000-8000-0000000000a2';
export const away = 'f0000000-0000-4000-8000-00000000000b';

const deploymentBeforeWorkspaceSpendPropsSchema = z.object({
  database: z.custom<PostgresDatabase>(),
});

/** A database migrated to the step before spend had a workspace, holding Ada and Grace. */
export class DeploymentBeforeWorkspaceSpend {
  readonly database: PostgresDatabase;

  private constructor(
    props: z.input<typeof deploymentBeforeWorkspaceSpendPropsSchema>,
  ) {
    this.database =
      deploymentBeforeWorkspaceSpendPropsSchema.parse(props).database;
  }

  async run(statements: readonly string[]): Promise<void> {
    for (const statement of statements) {
      await this.database.system.execute(statement);
    }
  }

  async rows(query: string): Promise<unknown[]> {
    const result = await this.database.system.execute(query);
    return result.rows;
  }

  /** A service account of the person's in the workspace. */
  async addServiceAccount(props: {
    ownerUserId: string;
    workspaceId: string;
    principalId: string;
  }): Promise<void> {
    await this.run([
      `insert into "user" (id, name, email, kind) values ('${props.principalId}', 'Bench', '${props.principalId}@example.com', 'service')`,
      `insert into service_profile (principal_id, owner_user_id, workspace_id, bench_id, description) values ('${props.principalId}', '${props.ownerUserId}', '${props.workspaceId}', '${props.principalId}', 'A bench')`,
    ]);
  }

  async upgrade(): Promise<void> {
    await this.database.migrate({ migrationsFolder: MigrationsFolder.path() });
  }

  async close(): Promise<void> {
    await this.database.close();
  }

  /** Stores each workspace in the order given, the first the oldest. */
  static async open(props: {
    serverUrl: string;
    name: string;
    workspaceIds: readonly string[];
  }): Promise<DeploymentBeforeWorkspaceSpend> {
    const deployment = new DeploymentBeforeWorkspaceSpend({
      database: await DatabaseBeforeMigration.create({
        serverUrl: props.serverUrl,
        name: props.name,
        migration: 'workspace_spend',
      }),
    });
    await deployment.run([
      `insert into "user" (id, name, email, kind) values ('${ada}', 'Ada', 'ada@example.com', 'user'), ('${grace}', 'Grace', 'grace@example.com', 'user')`,
      ...props.workspaceIds.map(
        (id, index) =>
          `insert into workspace (id, name, created_at) values ('${id}', 'Team', '2026-0${index + 1}-01T00:00:00Z')`,
      ),
    ]);
    return deployment;
  }
}
