import { eq, inArray } from 'drizzle-orm';
import pg from 'pg';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import { connectionJiraCredentialTable } from '#src/connections/repositories/jira-sites/jira-sites-table.ts';
import { DrizzleRateLimitPauseRepository } from '#src/connections/repositories/rate-limit-pauses/rate-limit-pause-repository.ts';
import { MigrationsFolder } from '#src/platform/__tests__/support/migrations-folder.ts';
import { PostgresDatabase } from '#src/platform/services/database/database.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { SeededConnection } from '#src/connections/__tests__/support/workspaces/seeded-connection.ts';

export const jiraPeople = {
  ada: '00000000-0000-4000-8000-0000000000a1',
  grace: '00000000-0000-4000-8000-0000000000a2',
} as const;

export const jiraSites = {
  adaExample: '00000000-0000-4000-8000-0000000000c1',
} as const;

/**
 * A migrated database of its own on the test Postgres, so test files running side by side
 * never reset each other's rows. It holds Ada and Grace, and no Jira sites, after each reset.
 */
export class RateLimitPauseDatabase {
  readonly database: PostgresDatabase;
  readonly pauses: DrizzleRateLimitPauseRepository;

  private constructor(props: { url: string }) {
    this.database = new PostgresDatabase({
      url: props.url,
      queryTimeoutMilliseconds: 0,
    });
    this.pauses = new DrizzleRateLimitPauseRepository({
      database: this.database,
    });
  }

  async reset(): Promise<void> {
    const system = this.database.system;
    await system
      .delete(connectionTable)
      .where(eq(connectionTable.provider, 'jira'));
    await system
      .delete(userTable)
      .where(inArray(userTable.id, Object.values(jiraPeople)));
    await system.insert(userTable).values([
      { id: jiraPeople.ada, name: 'Ada Example', email: 'ada@example.com' },
      {
        id: jiraPeople.grace,
        name: 'Grace Example',
        email: 'grace@example.com',
      },
    ]);
  }

  /** Stores a Jira site of `connectedBy` as the connections module does: a `guest` connection with its credential. */
  async addSite(props: { id: string; connectedBy: string }): Promise<void> {
    const site = 'example.atlassian.net';
    await SeededConnection.in(this.database, {
      id: props.id,
      provider: 'jira',
      kind: 'guest',
      accountExternalId: `account-${props.id}`,
      accountLogin: 'Ada Example',
      accountKind: 'user',
      accountUrl: `https://${site}`,
      connectedBy: props.connectedBy,
    });
    await this.database.system.insert(connectionJiraCredentialTable).values({
      connectionId: props.id,
      workspaceId: foundingWorkspaceId,
      connectedBy: props.connectedBy,
      site,
      email: 'ada@example.com',
      sealedToken: 'v1.sealed.for.test',
      lastFour: '6789',
    });
  }

  async close(): Promise<void> {
    await this.database.close();
  }

  /** The test database once the suite has opened it. */
  static required(
    store: RateLimitPauseDatabase | undefined,
  ): RateLimitPauseDatabase {
    if (store === undefined) {
      throw new TypeError('Set DASH_TEST_DATABASE_URL to run repository tests');
    }
    return store;
  }

  /** Creates `name` on the server at `serverUrl` when it is missing, and migrates it. */
  static async open(props: {
    serverUrl: string;
    name: string;
  }): Promise<RateLimitPauseDatabase> {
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
    const opened = new RateLimitPauseDatabase({ url: url.toString() });
    await opened.database.migrate({
      migrationsFolder: MigrationsFolder.path(),
    });
    return opened;
  }
}
