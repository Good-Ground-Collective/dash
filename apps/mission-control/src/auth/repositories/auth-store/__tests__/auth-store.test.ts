import { sql } from 'drizzle-orm';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';
import { z } from 'zod';

import { PasskeyBrowser } from '#src/auth/__tests__/support/passkey-browser.ts';
import { passkeyWebOrigin } from '#src/auth/__tests__/support/passkey-identity.ts';
import { DrizzleAuthStore } from '#src/auth/repositories/auth-store/auth-store.ts';
import {
  setupTokenTable,
  userTable,
} from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { BetterAuthIdentity } from '#src/auth/services/identity/identity.ts';
import { MigratedTestDatabase } from '#src/platform/__tests__/support/migrated-test-database.ts';
import { PostgresDatabase } from '#src/platform/services/database/database.ts';
import {
  workspaceMemberTable,
  workspaceTable,
} from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

const adapterSchema = z.object({
  options: z.object({
    adapterConfig: z.object({ transaction: z.unknown() }),
  }),
});

const unconnected = new PostgresDatabase({
  url: 'postgres://dash:dash@127.0.0.1:1/never_connected',
});

describe('DrizzleAuthStore', () => {
  afterEach(async () => {
    await unconnected.close();
  });

  it('turns on transactions, which the Drizzle adapter leaves off by default', () => {
    const { storage } = new DrizzleAuthStore({ database: unconnected });
    if (!(storage instanceof Function)) {
      throw new TypeError('Expected the Drizzle adapter factory');
    }

    const adapter = adapterSchema.parse(storage({}));

    expect(adapter.options.adapterConfig.transaction).toBeInstanceOf(Function);
  });
});

const databaseUrl = inject('databaseUrl');
let database: PostgresDatabase | undefined;

class FirstSetup {
  static database(): PostgresDatabase {
    if (database === undefined) {
      throw new TypeError('Set DASH_TEST_DATABASE_URL to run these tests');
    }
    return database;
  }

  /** Runs setup to the end against the test database. */
  static async run(): Promise<Response> {
    const identity = new BetterAuthIdentity({
      storage: new DrizzleAuthStore({ database: FirstSetup.database() })
        .storage,
      secret: 'test-secret-that-is-at-least-32-characters',
      baseUrl: 'http://localhost:3000',
      webOrigin: passkeyWebOrigin,
      trustedOrigins: [passkeyWebOrigin],
      secureCookies: false,
    });
    const token = await identity.issueSetupToken();
    const browser = new PasskeyBrowser({ identity, origin: passkeyWebOrigin });
    return browser.setUp({
      token: token ?? '',
      workspaceName: 'Analytical Engines',
    });
  }
}

beforeAll(async () => {
  if (databaseUrl !== null) {
    database = await MigratedTestDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_first_setup',
    });
  }
});
beforeEach(async () => {
  await database?.orm.delete(workspaceTable);
  await database?.orm.delete(userTable);
  await database?.orm.delete(setupTokenTable);
});
afterAll(async () => {
  await database?.close();
});

describe.skipIf(databaseUrl === null)('first setup in Postgres', () => {
  it('makes the first person the owner of the workspace they named', async () => {
    const response = await FirstSetup.run();

    expect(response.status).toBe(200);
    const [person] = await FirstSetup.database().orm.select().from(userTable);
    const [workspace] = await FirstSetup.database()
      .orm.select()
      .from(workspaceTable);
    expect(workspace?.name).toBe('Analytical Engines');
    expect(
      await FirstSetup.database().orm.select().from(workspaceMemberTable),
    ).toEqual([
      expect.objectContaining({
        workspaceId: workspace?.id,
        userId: person?.id,
        role: 'owner',
      }),
    ]);
  });

  it('creates neither the person nor the workspace when the membership fails', async () => {
    await FirstSetup.database().orm.execute(
      sql`alter table workspace_member add constraint refuse_members check (false) not valid`,
    );

    try {
      const response = await FirstSetup.run();

      expect(response.ok).toBe(false);
      expect(await FirstSetup.database().orm.select().from(userTable)).toEqual(
        [],
      );
      expect(
        await FirstSetup.database().orm.select().from(workspaceTable),
      ).toEqual([]);
      expect(
        await FirstSetup.database().orm.select().from(setupTokenTable),
      ).toHaveLength(1);
    } finally {
      await FirstSetup.database().orm.execute(
        sql`alter table workspace_member drop constraint refuse_members`,
      );
    }
  });
});
