import { randomUUID } from 'node:crypto';

import { z } from 'zod';

import { DatabaseBeforeMigration } from '#src/platform/__tests__/support/database-before-migration.ts';
import { MigrationsFolder } from '#src/platform/__tests__/support/migrations-folder.ts';
import type { PostgresDatabase } from '#src/platform/services/database/database.ts';

const person = 'f1000000-0000-4000-8000-000000000001';

const deploymentBeforeArtifactWorkspacesPropsSchema = z.object({
  database: z.custom<PostgresDatabase>(),
});

/** A database migrated to the step before artifacts had a workspace. */
export class DeploymentBeforeArtifactWorkspaces {
  readonly database: PostgresDatabase;

  private constructor(
    props: z.input<typeof deploymentBeforeArtifactWorkspacesPropsSchema>,
  ) {
    this.database =
      deploymentBeforeArtifactWorkspacesPropsSchema.parse(props).database;
  }

  /** A service account in `workspaceId` with one API key and one artifact titled `name` with one version. Answers the account's id. */
  async addPublisher(props: {
    name: string;
    workspaceId: string;
  }): Promise<string> {
    const principalId = randomUUID();
    const artifactId = randomUUID();
    const { name, workspaceId } = props;
    const system = this.database.system;
    await system.execute(
      `insert into "user" (id, name, email, kind) values ('${principalId}', '${name}', '${name}@example.com', 'service')`,
    );
    await system.execute(
      `insert into service_profile (principal_id, owner_user_id, workspace_id, agent_name, description) values ('${principalId}', '${person}', '${workspaceId}', '${name}', 'Publishes')`,
    );
    await system.execute(
      `insert into apikey (reference_id, key) values ('${principalId}', '${randomUUID()}')`,
    );
    await system.execute(
      `insert into artifact (id, service_profile_id, session_id, title, kind, latest_version) values ('${artifactId}', '${principalId}', 'session-1', '${name}', 'html', 1)`,
    );
    await system.execute(
      `insert into artifact_version (id, artifact_id, version, title, kind, widths, variants, addresses) values ('${randomUUID()}', '${artifactId}', 1, '${name}', 'html', '{compact}', '[]', '{}')`,
    );
    return principalId;
  }

  /** Deletes every API key of the account, as revoking them does. */
  async revokeKeys(principalId: string): Promise<void> {
    await this.database.system.execute(
      `delete from apikey where reference_id = '${principalId}'`,
    );
  }

  /** Deletes the account's user, as removing a service account does. */
  async removeAccount(principalId: string): Promise<void> {
    await this.database.system.execute(
      `delete from "user" where id = '${principalId}'`,
    );
  }

  async upgrade(): Promise<void> {
    await this.database.migrate({ migrationsFolder: MigrationsFolder.path() });
  }

  /** Each artifact by the workspace it ended up in. */
  async artifacts(): Promise<unknown[]> {
    const result = await this.database.system.execute(
      'select title, workspace_id as "workspaceId" from artifact order by title',
    );
    return result.rows;
  }

  async rowCounts(): Promise<unknown[]> {
    const result = await this.database.system.execute(
      'select (select count(*)::int from "user") as users, (select count(*)::int from service_profile) as profiles, (select count(*)::int from artifact) as artifacts, (select count(*)::int from artifact_version) as versions',
    );
    return result.rows;
  }

  static async open(props: {
    serverUrl: string;
    name: string;
    workspaceIds: readonly string[];
  }): Promise<DeploymentBeforeArtifactWorkspaces> {
    const deployment = new DeploymentBeforeArtifactWorkspaces({
      database: await DatabaseBeforeMigration.create({
        ...props,
        migration: 'artifact_workspaces',
      }),
    });
    await deployment.database.system.execute(
      `insert into "user" (id, name, email, kind) values ('${person}', 'Ada', 'ada@example.com', 'user')`,
    );
    for (const id of props.workspaceIds) {
      await deployment.database.system.execute(
        `insert into workspace (id, name) values ('${id}', 'Team')`,
      );
    }
    return deployment;
  }
}
