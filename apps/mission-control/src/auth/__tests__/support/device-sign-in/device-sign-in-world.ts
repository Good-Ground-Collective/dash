import { sql } from 'drizzle-orm';
import pg from 'pg';
import { z } from 'zod';

import { DeviceSignInPerson } from '#src/auth/__tests__/support/device-sign-in/device-sign-in-person.ts';
import { PasskeyBrowser } from '#src/auth/__tests__/support/passkey-browser.ts';
import { passkeyWebOrigin } from '#src/auth/__tests__/support/passkey-identity.ts';
import { AuthModule } from '#src/auth/module.ts';
import { DrizzleAuthStore } from '#src/auth/repositories/auth-store/auth-store.ts';
import { DrizzleServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import { StoredDeviceRegistry } from '#src/auth/services/device-registry/device-registry.ts';
import { deviceBearerPattern } from '#src/auth/services/identity/identity.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';
import { MigrationsFolder } from '#src/platform/__tests__/support/migrations-folder.ts';
import { PostgresDatabase } from '#src/platform/services/database/database.ts';

const addressSchema = z.object({ port: z.number() });
const tableNamesSchema = z.array(z.object({ tableName: z.string() }));

/**
 * Mission Control's auth on a migrated Postgres of its own, listening on a local port so a
 * phone can reach it over HTTP through the same Fastify guards the app runs, with a person who
 * signs in with a passkey in a browser that talks to the same auth handler.
 */
export class DeviceSignInWorld {
  readonly database: PostgresDatabase;
  readonly baseUrl: string;
  private readonly app: ZodFastifyInstance;
  private readonly auth: AuthModule;

  private constructor(props: {
    auth: AuthModule;
    database: PostgresDatabase;
    app: ZodFastifyInstance;
    baseUrl: string;
  }) {
    this.auth = props.auth;
    this.database = props.database;
    this.app = props.app;
    this.baseUrl = props.baseUrl;
  }

  /** Empties the database and signs in the first person with a passkey, just now. */
  async signedInPerson(): Promise<DeviceSignInPerson> {
    await this.clear();
    const browser = new PasskeyBrowser({
      identity: this.auth.identity,
      origin: passkeyWebOrigin,
    });
    const token = await this.auth.identity.issueSetupToken();
    const response = await browser.setUp({ token: token ?? '' });
    if (!response.ok) {
      throw new Error(`Setup failed: ${await response.text()}`);
    }
    return new DeviceSignInPerson({ browser, baseUrl: this.baseUrl });
  }

  /** Moves every session's start back, as if the sign-in happened `minutes` ago. */
  async ageSessions(props: { minutes: number }): Promise<void> {
    await this.database.orm.execute(
      sql`update session set created_at = now() - make_interval(mins => ${props.minutes})`,
    );
  }

  async sessionCount(): Promise<number> {
    const counted = await this.database.orm.execute(
      sql`select count(*)::int as sessions from session`,
    );
    return z.object({ sessions: z.number() }).parse(counted.rows[0]).sessions;
  }

  async deviceCount(): Promise<number> {
    const counted = await this.database.orm.execute(
      sql`select count(*)::int as devices from device_token`,
    );
    return z.object({ devices: z.number() }).parse(counted.rows[0]).devices;
  }

  /** Every table's rows as text, to look for something that should never be stored. */
  async everythingStored(): Promise<string> {
    const tables = tableNamesSchema.parse(
      (
        await this.database.orm.execute(
          sql`select table_name as "tableName" from information_schema.tables where table_schema = 'public'`,
        )
      ).rows,
    );
    const dumps = await Promise.all(
      tables.map((table) =>
        this.database.orm.execute(
          sql`select coalesce(string_agg(t::text, ' '), '') as dump from ${sql.identifier(table.tableName)} t`,
        ),
      ),
    );
    return JSON.stringify(dumps.map((dump) => dump.rows));
  }

  async stop(): Promise<void> {
    await this.app.close();
    await this.database.close();
  }

  private async clear(): Promise<void> {
    const orm = this.database.orm;
    await orm.execute(sql`delete from device_token`);
    await orm.execute(sql`delete from "user"`);
    await orm.execute(sql`delete from setup_token`);
  }

  /** The world once the suite has started it. */
  static required(world: DeviceSignInWorld | undefined): DeviceSignInWorld {
    if (world === undefined) {
      throw new TypeError(
        'Set DASH_TEST_DATABASE_URL to run device sign-in tests',
      );
    }
    return world;
  }

  /** Migrates `name` on the server at `serverUrl`, creating it when it is missing, and starts Mission Control on it. */
  static async start(props: {
    serverUrl: string;
    name: string;
  }): Promise<DeviceSignInWorld> {
    const database = await DeviceSignInWorld.migrated(props);
    const auth = new AuthModule({
      store: new DrizzleAuthStore({ database }),
      servicePrincipalRepository: new DrizzleServicePrincipalRepository({
        database,
      }),
      apiKeyPrefix: 'dash_dev_',
      secret: 'test-secret-that-is-at-least-32-characters',
      baseUrl: 'http://localhost:3000',
      webOrigin: passkeyWebOrigin,
      trustedOrigins: [passkeyWebOrigin],
      secureCookies: false,
      deviceRegistry: StoredDeviceRegistry.on({ database }),
    });
    const app = await new HttpServer({
      config: {
        corsOrigins: [passkeyWebOrigin],
        environment: 'test',
        logLevel: 'silent',
      },
      modules: [auth],
      carriesNativeCredential: (authorization) =>
        deviceBearerPattern.test(authorization),
    }).build();
    await app.listen({ port: 0, host: '127.0.0.1' });

    const { port } = addressSchema.parse(app.server.address());
    return new DeviceSignInWorld({
      auth,
      database,
      app,
      baseUrl: `http://127.0.0.1:${port}`,
    });
  }

  private static async migrated(props: {
    serverUrl: string;
    name: string;
  }): Promise<PostgresDatabase> {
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
    const database = new PostgresDatabase({
      url: url.toString(),
      queryTimeoutMilliseconds: 0,
    });
    await database.migrate({
      migrationsFolder: MigrationsFolder.path(),
    });
    return database;
  }
}
