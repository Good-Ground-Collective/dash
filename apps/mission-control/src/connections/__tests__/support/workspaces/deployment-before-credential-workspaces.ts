import { DatabaseBeforeMigration } from '#src/platform/__tests__/support/database-before-migration.ts';
import { MigrationsFolder } from '#src/platform/__tests__/support/migrations-folder.ts';
import type { PostgresDatabase } from '#src/platform/services/database/database.ts';

const person = 'f0000000-0000-4000-8000-000000000001';

export const credentialWorkspaces = {
  first: 'f0000000-0000-4000-8000-0000000000a1',
  second: 'f0000000-0000-4000-8000-0000000000a2',
} as const;

/** A `guest` connection as stored before its credential named a workspace. */
export interface OldGuestConnection {
  id: string;
  workspaceId: string;
  createdAt: string;
}

/** A database migrated to the step before guest and Jira credentials had a workspace. */
export class DeploymentBeforeCredentialWorkspaces {
  readonly database: PostgresDatabase;

  private constructor(database: PostgresDatabase) {
    this.database = database;
  }

  async addGuestToken(
    props: OldGuestConnection & {
      organization: string;
      expiresAt: string | null;
    },
  ): Promise<void> {
    await this.addConnection({ ...props, provider: 'github' });
    const expiresAt =
      props.expiresAt === null ? 'null' : `'${props.expiresAt}'`;
    await this.run(
      `insert into connection_github_guest_credential (connection_id, connected_by, organization, viewer_login, sealed_token, last_four, expires_at) values ('${props.id}', '${await this.newPerson()}', '${props.organization}', 'ada', 'v1.sealed', 'abcd', ${expiresAt})`,
    );
  }

  async addJiraSite(
    props: OldGuestConnection & { site: string; email: string },
  ): Promise<void> {
    await this.addConnection({ ...props, provider: 'jira' });
    await this.run(
      `insert into connection_jira_credential (connection_id, connected_by, site, email, sealed_token, last_four) values ('${props.id}', '${await this.newPerson()}', '${props.site}', '${props.email}', 'v1.sealed', 'abcd')`,
    );
    await this.run(
      `insert into connection_jira_follow (connection_id, issue_key, summary, kind) values ('${props.id}', 'ACME-1', 'Guided setup', 'epic')`,
    );
  }

  async upgrade(): Promise<void> {
    await this.database.migrate({ migrationsFolder: MigrationsFolder.path() });
  }

  async rows(query: string): Promise<unknown[]> {
    const result = await this.database.orm.execute(query);
    return result.rows;
  }

  private async run(statement: string): Promise<void> {
    await this.database.orm.execute(statement);
  }

  private async addConnection(
    props: OldGuestConnection & { provider: string },
  ): Promise<void> {
    await this.run(
      `insert into connection (id, workspace_id, provider, kind, account_external_id, account_login, account_kind, account_url, connected_by, created_at) values ('${props.id}', '${props.workspaceId}', '${props.provider}', 'guest', '1', 'acme', 'organization', 'https://example.com', '${person}', '${props.createdAt}')`,
    );
  }

  /** Someone else for each credential, since one person held an organization or site only once. */
  private async newPerson(): Promise<string> {
    const id = crypto.randomUUID();
    await this.run(
      `insert into "user" (id, name, email, kind) values ('${id}', 'Grace', '${id}@example.com', 'user')`,
    );
    return id;
  }

  static async open(props: {
    serverUrl: string;
    name: string;
    workspaces: readonly string[];
  }): Promise<DeploymentBeforeCredentialWorkspaces> {
    const deployment = new DeploymentBeforeCredentialWorkspaces(
      await DatabaseBeforeMigration.create({
        ...props,
        migration: 'workspace_credentials',
      }),
    );
    await deployment.run(
      `insert into "user" (id, name, email, kind) values ('${person}', 'Ada', 'ada@example.com', 'user')`,
    );
    for (const id of props.workspaces) {
      await deployment.run(
        `insert into workspace (id, name) values ('${id}', 'Team')`,
      );
    }
    return deployment;
  }

  /** The id of the guest connection a test calls `label`; a lower label sorts first. */
  static connectionId(label: string): string {
    return `f0000000-0000-4000-8000-000000000${label}`;
  }
}
