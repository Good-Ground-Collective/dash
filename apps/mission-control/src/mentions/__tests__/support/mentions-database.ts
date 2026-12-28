import { and, eq, inArray } from 'drizzle-orm';
import pg from 'pg';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import { connectionGithubGuestCredentialTable } from '#src/connections/repositories/github-guests/github-guests-table.ts';
import { connectionJiraCredentialTable } from '#src/connections/repositories/jira-sites/jira-sites-table.ts';
import { linkedAccountTable } from '#src/connections/repositories/linked-accounts/linked-accounts-table.ts';
import { webhookDeliveryTable } from '#src/connections/repositories/webhook-deliveries/webhook-deliveries-table.ts';
import { DrizzleMentionRecipientRepository } from '#src/mentions/repositories/mention-recipients/mention-recipient-repository.ts';
import { DrizzleMentionSyncRepository } from '#src/mentions/repositories/mention-sync/mention-sync-repository.ts';
import { DrizzleMentionRepository } from '#src/mentions/repositories/mentions/mention-repository.ts';
import { DrizzleWebhookPayloadRepository } from '#src/mentions/repositories/webhook-payloads/webhook-payload-repository.ts';
import { MigrationsFolder } from '#src/platform/__tests__/support/migrations-folder.ts';
import { PostgresDatabase } from '#src/platform/services/database/database.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import {
  workspaceMemberTable,
  workspaceTable,
} from '#src/workspaces/repositories/workspaces/workspaces-table.ts';
import { SeededFoundingWorkspace } from '#src/workspaces/__tests__/support/seeded-founding-workspace.ts';
import { SeededConnection } from '#src/connections/__tests__/support/workspaces/seeded-connection.ts';

export const mentionPeople = {
  ada: '00000000-0000-4000-8000-0000000000a1',
  grace: '00000000-0000-4000-8000-0000000000a2',
} as const;

export const otherWorkspaceId = '00000000-0000-4000-8000-0000000000b0';

export const mentionConnections = {
  githubGuest: '00000000-0000-4000-8000-0000000000c1',
  jiraSite: '00000000-0000-4000-8000-0000000000c2',
  graceJiraSite: '00000000-0000-4000-8000-0000000000c3',
  adaSecondJiraSite: '00000000-0000-4000-8000-0000000000c4',
  adaOtherWorkspaceGithubGuest: '00000000-0000-4000-8000-0000000000c5',
  graceGithubGuest: '00000000-0000-4000-8000-0000000000c6',
} as const;

/**
 * A migrated database of its own on the test Postgres, so test files running side by side
 * never reset each other's rows. It holds Ada and Grace, both members of the founding
 * workspace, and nothing else of theirs, after each reset.
 */
export class MentionsDatabase {
  readonly database: PostgresDatabase;
  readonly mentions: DrizzleMentionRepository;
  readonly targets: DrizzleMentionSyncRepository;
  readonly people: DrizzleMentionRecipientRepository;
  readonly payloads: DrizzleWebhookPayloadRepository;

  private constructor(props: { url: string }) {
    this.database = new PostgresDatabase({
      url: props.url,
      queryTimeoutMilliseconds: 0,
    });
    const { database } = this;
    this.mentions = new DrizzleMentionRepository({ database });
    this.targets = new DrizzleMentionSyncRepository({ database });
    this.people = new DrizzleMentionRecipientRepository({ database });
    this.payloads = new DrizzleWebhookPayloadRepository({ database });
  }

  async reset(): Promise<void> {
    const system = this.database.system;
    await system.delete(webhookDeliveryTable);
    await system.delete(connectionTable);
    await system
      .delete(userTable)
      .where(inArray(userTable.id, Object.values(mentionPeople)));
    await system.insert(userTable).values([
      { id: mentionPeople.ada, name: 'Ada Example', email: 'ada@example.com' },
      {
        id: mentionPeople.grace,
        name: 'Grace Example',
        email: 'grace@example.com',
      },
    ]);
    await SeededFoundingWorkspace.in(this.database);
    await system.insert(workspaceMemberTable).values(
      Object.values(mentionPeople).map((userId) => ({
        workspaceId: foundingWorkspaceId,
        userId,
        role: 'member' as const,
      })),
    );
  }

  /** Stores a second workspace and answers its id. `memberOf` joins that workspace. `only` also takes that person out of the founding workspace. */
  async addWorkspace(
    props: { memberOf?: string; only?: boolean } = {},
  ): Promise<string> {
    const system = this.database.system;
    await system
      .insert(workspaceTable)
      .values({ id: otherWorkspaceId, name: 'ThinkLP' })
      .onConflictDoNothing();
    if (props.memberOf !== undefined) {
      await system.insert(workspaceMemberTable).values({
        workspaceId: otherWorkspaceId,
        userId: props.memberOf,
        role: 'member',
      });
      if (props.only === true) {
        await this.leave(props.memberOf);
      }
    }
    return otherWorkspaceId;
  }

  /** Takes the person out of the founding workspace. */
  async leave(userId: string): Promise<void> {
    await this.database.system
      .delete(workspaceMemberTable)
      .where(
        and(
          eq(workspaceMemberTable.workspaceId, foundingWorkspaceId),
          eq(workspaceMemberTable.userId, userId),
        ),
      );
  }

  /** Stores a GitHub organization of `connectedBy` as the connections module does: a `guest` connection with its credential, in the founding workspace unless another is named. */
  async addGithubGuest(props: {
    id: string;
    workspaceId?: string;
    connectedBy: string;
    viewerLogin: string;
  }): Promise<void> {
    const workspaceId = props.workspaceId ?? foundingWorkspaceId;
    await SeededConnection.in(this.database, {
      id: props.id,
      workspaceId,
      provider: 'github',
      kind: 'guest',
      accountExternalId: `org-${props.id}`,
      accountLogin: 'acme-widgets',
      accountKind: 'organization',
      accountUrl: 'https://github.com/acme-widgets',
      connectedBy: props.connectedBy,
    });
    await this.database.system
      .insert(connectionGithubGuestCredentialTable)
      .values({
        connectionId: props.id,
        workspaceId,
        connectedBy: props.connectedBy,
        organization: 'acme-widgets',
        viewerLogin: props.viewerLogin,
        sealedToken: 'v1.sealed.for.test',
        lastFour: '6789',
      });
  }

  /** Stores a Jira site of `connectedBy`, whose connection holds the Atlassian account id the credential acts as. */
  async addJiraSite(props: {
    id: string;
    workspaceId?: string;
    email?: string;
    connectedBy: string;
    accountId: string;
  }): Promise<void> {
    const workspaceId = props.workspaceId ?? foundingWorkspaceId;
    await SeededConnection.in(this.database, {
      id: props.id,
      workspaceId,
      provider: 'jira',
      kind: 'guest',
      accountExternalId: props.accountId,
      accountLogin: 'Ada Example',
      accountKind: 'user',
      accountUrl: 'https://example.atlassian.net',
      connectedBy: props.connectedBy,
    });
    await this.database.system.insert(connectionJiraCredentialTable).values({
      connectionId: props.id,
      workspaceId,
      connectedBy: props.connectedBy,
      site: 'example.atlassian.net',
      email: props.email ?? 'ada@example.com',
      sealedToken: 'v1.sealed.for.test',
      lastFour: '6789',
    });
  }

  async linkGithub(props: { userId: string; login: string }): Promise<void> {
    await this.linkAccount({ ...props, provider: 'github' });
  }

  /** Links `userId` to an account on `provider`, as the connections module does for a sign-in. */
  async linkAccount(props: {
    userId: string;
    provider: string;
    login: string;
  }): Promise<void> {
    await this.database.system.insert(linkedAccountTable).values({
      userId: props.userId,
      provider: props.provider,
      externalId: `${props.provider}-${props.login}`,
      login: props.login,
      url: `https://${props.provider}.example.com/${props.login}`,
      sealedAccessToken: 'v1.sealed.for.test',
    });
  }

  async close(): Promise<void> {
    await this.database.close();
  }

  /** The test database once the suite has opened it. */
  static required(store: MentionsDatabase | undefined): MentionsDatabase {
    if (store === undefined) {
      throw new TypeError('Set DASH_TEST_DATABASE_URL to run repository tests');
    }
    return store;
  }

  /** Creates `name` on the server at `serverUrl` when it is missing, and migrates it. */
  static async open(props: {
    serverUrl: string;
    name: string;
  }): Promise<MentionsDatabase> {
    const server = new pg.Client({ connectionString: props.serverUrl });
    await server.connect();
    try {
      const existing = await server.query(
        'select 1 from pg_database where datname = $1',
        [props.name],
      );
      if (existing.rowCount === 0) {
        await server.query(`create database "${props.name}"`);
      }
    } finally {
      await server.end();
    }

    const url = new URL(props.serverUrl);
    url.pathname = `/${props.name}`;
    const opened = new MentionsDatabase({ url: url.toString() });
    await opened.database.migrate({
      migrationsFolder: MigrationsFolder.path(),
    });
    return opened;
  }
}
