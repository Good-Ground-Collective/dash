import pg from 'pg';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { DrizzleDeviceTokenRepository } from '#src/auth/repositories/device-tokens/device-token-repository.ts';
import { deviceTokenTable } from '#src/auth/repositories/device-tokens/device-tokens-table.ts';
import {
  adaId,
  graceId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { MigrationsFolder } from '#src/platform/__tests__/support/migrations-folder.ts';
import { PostgresDatabase } from '#src/platform/services/database/database.ts';

/**
 * A migrated database of its own on the test Postgres, so test files running side by side
 * never reset each other's rows. It holds Ada and Grace, reset before each test.
 */
export class DeviceTokensDatabase {
  readonly database: PostgresDatabase;
  readonly tokens: DrizzleDeviceTokenRepository;

  private constructor(props: { url: string }) {
    this.database = new PostgresDatabase({
      url: props.url,
      queryTimeoutMilliseconds: 0,
    });
    this.tokens = new DrizzleDeviceTokenRepository({
      database: this.database,
    });
  }

  async reset(): Promise<void> {
    const system = this.database.system;
    await system.delete(deviceTokenTable);
    await system.delete(userTable);

    await system.insert(userTable).values([
      {
        id: adaId,
        name: 'Ada',
        email: 'ada@example.com',
        createdAt: new Date('2026-01-01T00:00:00Z'),
      },
      {
        id: graceId,
        name: 'Grace',
        email: 'grace@example.com',
        createdAt: new Date('2026-02-01T00:00:00Z'),
      },
    ]);
  }

  async close(): Promise<void> {
    await this.database.close();
  }

  /** The test database once the suite has opened it. */
  static required(
    store: DeviceTokensDatabase | undefined,
  ): DeviceTokensDatabase {
    if (store === undefined) {
      throw new TypeError('Set DASH_TEST_DATABASE_URL to run repository tests');
    }
    return store;
  }

  /** Creates `name` on the server at `serverUrl` when it is missing, and migrates it. */
  static async open(props: {
    serverUrl: string;
    name: string;
  }): Promise<DeviceTokensDatabase> {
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
    const opened = new DeviceTokensDatabase({ url: url.toString() });
    await opened.database.migrate({
      migrationsFolder: MigrationsFolder.path(),
    });
    return opened;
  }
}
