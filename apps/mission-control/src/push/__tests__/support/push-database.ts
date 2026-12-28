import pg from 'pg';

import { deviceTokenTable } from '#src/auth/repositories/device-tokens/device-tokens-table.ts';
import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import {
  adaPhoneId,
  gracePhoneId,
} from '#src/push/__tests__/support/push-ids.ts';
import {
  adaId,
  graceId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { MigrationsFolder } from '#src/platform/__tests__/support/migrations-folder.ts';
import { PostgresDatabase } from '#src/platform/services/database/database.ts';
import { DrizzleApnsRegistrationRepository } from '#src/push/repositories/apns-registrations/apns-registration-repository.ts';
import { apnsRegistrationTable } from '#src/push/repositories/apns-registrations/apns-registrations-table.ts';
import { DrizzlePushSubscriptionRepository } from '#src/push/repositories/push-subscriptions/push-subscription-repository.ts';
import { pushSubscriptionTable } from '#src/push/repositories/push-subscriptions/push-subscriptions-table.ts';

/**
 * A migrated database of its own on the test Postgres, so test files running side by side
 * never reset each other's rows. It holds Ada and Grace, each with a phone, reset before each test.
 */
export class PushDatabase {
  readonly database: PostgresDatabase;
  readonly subscriptions: DrizzlePushSubscriptionRepository;
  readonly apnsRegistrations: DrizzleApnsRegistrationRepository;

  private constructor(props: { url: string }) {
    this.database = new PostgresDatabase({
      url: props.url,
      queryTimeoutMilliseconds: 0,
    });
    this.subscriptions = new DrizzlePushSubscriptionRepository({
      database: this.database,
    });
    this.apnsRegistrations = new DrizzleApnsRegistrationRepository({
      database: this.database,
    });
  }

  async reset(): Promise<void> {
    const system = this.database.system;
    await system.delete(pushSubscriptionTable);
    await system.delete(apnsRegistrationTable);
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
    await system.insert(deviceTokenTable).values([
      {
        id: adaPhoneId,
        userId: adaId,
        tokenHash: 'hash-ada-phone',
        tokenStart: 'adaph1',
        name: 'Ada’s iPhone',
        platform: 'ios',
      },
      {
        id: gracePhoneId,
        userId: graceId,
        tokenHash: 'hash-grace-phone',
        tokenStart: 'grace1',
        name: 'Grace’s iPhone',
        platform: 'ios',
      },
    ]);
  }

  async close(): Promise<void> {
    await this.database.close();
  }

  /** The test database once the suite has opened it. */
  static required(store: PushDatabase | undefined): PushDatabase {
    if (store === undefined) {
      throw new TypeError('Set DASH_TEST_DATABASE_URL to run repository tests');
    }
    return store;
  }

  /** Creates `name` on the server at `serverUrl` when it is missing, and migrates it. */
  static async open(props: {
    serverUrl: string;
    name: string;
  }): Promise<PushDatabase> {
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
    const opened = new PushDatabase({ url: url.toString() });
    await opened.database.migrate({
      migrationsFolder: MigrationsFolder.path(),
    });
    return opened;
  }
}
