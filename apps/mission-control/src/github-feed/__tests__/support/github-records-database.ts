import { eq } from 'drizzle-orm';
import pg from 'pg';
import { z } from 'zod';

import { DrizzleNeedsYouItemRepository } from '#src/agents/repositories/needs-you-items/needs-you-item-repository.ts';
import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import {
  connectionRepositoryTable,
  connectionTable,
} from '#src/connections/repositories/connections/connections-table.ts';
import {
  adaId,
  graceId,
  graceWorkspaceId,
  guestId,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { DrizzleGithubRecordReader } from '#src/github-feed/repositories/github-records/github-record-reader.ts';
import { DrizzleGithubRecordWriter } from '#src/github-feed/repositories/github-records/github-record-writer.ts';
import { MigrationsFolder } from '#src/platform/__tests__/support/migrations-folder.ts';
import { PostgresDatabase } from '#src/platform/services/database/database.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { SeededFoundingWorkspace } from '#src/workspaces/__tests__/support/seeded-founding-workspace.ts';
import { SeededConnection } from '#src/connections/__tests__/support/workspaces/seeded-connection.ts';

const githubRecordsDatabasePropsSchema = z.object({ url: z.string() });

/**
 * A migrated database of its own on the test Postgres, so test files running side by side
 * never reset each other's rows. It holds Ada, her owned acme connection and a guest
 * connection, reset before each test.
 */
export class GithubRecordsDatabase {
  readonly database: PostgresDatabase;
  readonly reader: DrizzleGithubRecordReader;
  readonly writer: DrizzleGithubRecordWriter;
  readonly needsYou: DrizzleNeedsYouItemRepository;

  private constructor(props: z.input<typeof githubRecordsDatabasePropsSchema>) {
    const { url } = githubRecordsDatabasePropsSchema.parse(props);
    this.database = new PostgresDatabase({
      url,
      queryTimeoutMilliseconds: 0,
    });
    this.reader = new DrizzleGithubRecordReader({ database: this.database });
    this.writer = new DrizzleGithubRecordWriter({ database: this.database });
    this.needsYou = new DrizzleNeedsYouItemRepository({
      database: this.database,
    });
  }

  async reset(): Promise<void> {
    const system = this.database.system;
    await system.delete(connectionTable);
    await system.delete(userTable).where(eq(userTable.id, adaId));
    await system
      .insert(userTable)
      .values({ id: adaId, name: 'Ada', email: 'ada@example.com' });
    await SeededFoundingWorkspace.in(this.database);
    await system.insert(connectionTable).values([
      {
        id: ownedId,
        workspaceId: foundingWorkspaceId,
        provider: 'github',
        kind: 'owned',
        installationId: '42',
        accountExternalId: '9919',
        accountLogin: 'acme',
        accountKind: 'organization',
        accountUrl: 'https://github.com/acme',
        settingsUrl:
          'https://github.com/organizations/acme/settings/installations/42',
        repositorySelection: 'selected',
        connectedBy: adaId,
      },
      {
        id: guestId,
        workspaceId: foundingWorkspaceId,
        provider: 'github',
        kind: 'guest',
        accountExternalId: '583231',
        accountLogin: 'ada',
        accountKind: 'user',
        accountUrl: 'https://github.com/ada',
        connectedBy: adaId,
      },
    ]);
    await system.insert(connectionRepositoryTable).values([
      {
        connectionId: ownedId,
        externalId: '1',
        fullName: 'acme/app',
        url: 'https://github.com/acme/app',
        defaultBranch: 'main',
        archived: false,
      },
      {
        connectionId: ownedId,
        externalId: '2',
        fullName: 'acme/old',
        url: 'https://github.com/acme/old',
        defaultBranch: 'main',
        archived: true,
      },
    ]);
  }

  /** Adds Grace, who has no connection of her own. */
  async addGrace(): Promise<void> {
    const system = this.database.system;
    await system.delete(userTable).where(eq(userTable.id, graceId));
    await system
      .insert(userTable)
      .values({ id: graceId, name: 'Grace', email: 'grace@example.com' });
  }

  /** A connection Grace made: an owned one when it has an installation and a guest one otherwise, in the founding workspace unless it is `elsewhere`. Answers its id. */
  async addGracesConnection(
    props: { installationId?: string; elsewhere?: boolean } = {},
  ): Promise<string> {
    const login = `graces-${crypto.randomUUID()}`;
    const row = {
      workspaceId:
        props.elsewhere === true ? graceWorkspaceId : foundingWorkspaceId,
      provider: 'github' as const,
      accountExternalId: login,
      accountLogin: login,
      accountKind: 'organization' as const,
      accountUrl: `https://github.com/${login}`,
      connectedBy: graceId,
    };
    if (props.installationId === undefined) {
      return SeededConnection.in(this.database, { ...row, kind: 'guest' });
    }
    return SeededConnection.in(this.database, {
      ...row,
      kind: 'owned',
      installationId: props.installationId,
      settingsUrl: `https://github.com/organizations/${login}/settings/installations`,
      repositorySelection: 'all',
    });
  }

  async close(): Promise<void> {
    await this.database.close();
  }

  /** The test database once the suite has opened it. */
  static required(
    store: GithubRecordsDatabase | undefined,
  ): GithubRecordsDatabase {
    if (store === undefined) {
      throw new TypeError('Set DASH_TEST_DATABASE_URL to run repository tests');
    }
    return store;
  }

  /** Creates `name` on the server at `serverUrl` when it is missing, and migrates it. */
  static async open(props: {
    serverUrl: string;
    name: string;
  }): Promise<GithubRecordsDatabase> {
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
    const opened = new GithubRecordsDatabase({ url: url.toString() });
    await opened.database.migrate({
      migrationsFolder: MigrationsFolder.path(),
    });
    return opened;
  }
}
