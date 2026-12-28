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

  private constructor(props: { database: PostgresDatabase }) {
    this.database = props.database;
  }

  async addGuestToken(
    props: OldGuestConnection & {
      organization: string;
      expiresAt: string | null;
    },
  ): Promise<void> {
    const connectedBy = await this.newPerson();
    await this.addConnection({ ...props, provider: 'github', connectedBy });
    const expiresAt =
      props.expiresAt === null ? 'null' : `'${props.expiresAt}'`;
    await this.run(
      `insert into connection_github_guest_credential (connection_id, connected_by, organization, viewer_login, sealed_token, last_four, expires_at) values ('${props.id}', '${connectedBy}', '${props.organization}', 'ada', 'v1.sealed', 'abcd', ${expiresAt})`,
    );
  }

  async addJiraSite(
    props: OldGuestConnection & { site: string; email: string },
  ): Promise<void> {
    const connectedBy = await this.newPerson();
    await this.addConnection({ ...props, provider: 'jira', connectedBy });
    await this.run(
      `insert into connection_jira_credential (connection_id, connected_by, site, email, sealed_token, last_four) values ('${props.id}', '${connectedBy}', '${props.site}', '${props.email}', 'v1.sealed', 'abcd')`,
    );
    await this.run(
      `insert into connection_jira_follow (connection_id, issue_key, summary, kind) values ('${props.id}', 'ACME-1', 'Guided setup', 'epic')`,
    );
  }

  /** A `guest` connection with no credential yet. */
  async addConnection(
    props: OldGuestConnection & { provider: string; connectedBy?: string },
  ): Promise<void> {
    await this.run(
      `insert into connection (id, workspace_id, provider, kind, account_external_id, account_login, account_kind, account_url, connected_by, created_at) values ('${props.id}', '${props.workspaceId}', '${props.provider}', 'guest', '1', 'acme', 'organization', 'https://example.com', '${props.connectedBy ?? person}', '${props.createdAt}')`,
    );
  }

  /** Gives the upgraded `connectionId` a guest token that names `workspaceId`. */
  async insertGuestToken(props: {
    connectionId: string;
    workspaceId: string;
  }): Promise<void> {
    await this.run(
      `insert into connection_github_guest_credential (connection_id, workspace_id, connected_by, organization, viewer_login, sealed_token, last_four) values ('${props.connectionId}', '${props.workspaceId}', '${person}', 'acme-gadgets', 'ada', 'v1.sealed', 'abcd')`,
    );
  }

  /** Gives the upgraded `connectionId` a Jira credential that names `workspaceId`. */
  async insertJiraCredential(props: {
    connectionId: string;
    workspaceId: string;
  }): Promise<void> {
    await this.run(
      `insert into connection_jira_credential (connection_id, workspace_id, connected_by, site, email, sealed_token, last_four) values ('${props.connectionId}', '${props.workspaceId}', '${person}', 'other.atlassian.net', 'dev@example.com', 'v1.sealed', 'abcd')`,
    );
  }

  async upgrade(): Promise<void> {
    await this.database.migrate({ migrationsFolder: MigrationsFolder.path() });
  }

  async rows(query: string): Promise<unknown[]> {
    const result = await this.database.system.execute(query);
    return result.rows;
  }

  private async run(statement: string): Promise<void> {
    await this.database.system.execute(statement);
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
    const deployment = new DeploymentBeforeCredentialWorkspaces({
      database: await DatabaseBeforeMigration.create({
        ...props,
        migration: 'workspace_credentials',
      }),
    });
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
