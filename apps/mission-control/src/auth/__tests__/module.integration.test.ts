import { sql } from 'drizzle-orm';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { AgentReporterGuard } from '#src/agents/services/agent-reporter-guard/agent-reporter-guard.ts';
import {
  ServiceAccountOwner,
  artifactOrigin,
  studioBench,
} from '#src/auth/__tests__/support/service-account-owner.ts';
import { PasskeyBrowser } from '#src/auth/__tests__/support/passkey-browser.ts';
import {
  PasskeyIdentity,
  passkeyWebOrigin,
} from '#src/auth/__tests__/support/passkey-identity.ts';
import { serviceAccountListSchema } from '#src/auth/contracts/service-account.ts';
import { ApiKeyScopeError } from '#src/auth/errors.ts';
import { DrizzleAuthStore } from '#src/auth/repositories/auth-store/auth-store.ts';
import {
  setupTokenTable,
  userTable,
} from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { BetterAuthIdentity } from '#src/auth/services/identity/identity.ts';
import { MigratedTestDatabase } from '#src/platform/__tests__/support/migrated-test-database.ts';
import type { PostgresDatabase } from '#src/platform/services/database/database.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { DrizzleWorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

describe('first setup', () => {
  it('leaves the first person owning a workspace with the name they gave', async () => {
    const fixture = new PasskeyIdentity();

    const response = await fixture.browser().setUp({
      token: await fixture.issueToken(),
      workspaceName: '  Difference Engines  ',
    });

    expect(response.status).toBe(200);
    const [workspace] = fixture.tables.workspace;
    expect(fixture.tables.workspace).toEqual([
      expect.objectContaining({ name: 'Difference Engines' }),
    ]);
    expect(fixture.tables.workspaceMember).toEqual([
      expect.objectContaining({
        workspaceId: workspace?.id,
        userId: fixture.tables.user[0]?.id,
        role: 'owner',
      }),
    ]);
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

  static async person(): Promise<typeof userTable.$inferSelect> {
    const [person] = await FirstSetup.database()
      .system.select()
      .from(userTable);
    if (person === undefined) {
      throw new TypeError('Setup created no person');
    }
    return person;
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

describe.skipIf(databaseUrl === null)('first setup in Postgres', () => {
  beforeAll(async () => {
    if (databaseUrl !== null) {
      database = await MigratedTestDatabase.open({
        serverUrl: databaseUrl,
        name: 'dash_test_first_setup',
      });
    }
  });
  beforeEach(async () => {
    await database?.system.delete(workspaceTable);
    await database?.system.delete(userTable);
    await database?.system.delete(setupTokenTable);
  });
  afterAll(async () => {
    await database?.close();
  });

  it('makes the first person the owner of the workspace they named', async () => {
    const response = await FirstSetup.run();

    expect(response.status).toBe(200);
    const person = await FirstSetup.person();
    const [workspace] = await FirstSetup.database()
      .system.select()
      .from(workspaceTable);
    const workspaces = new DrizzleWorkspaceRepository({
      database: FirstSetup.database(),
    });
    expect(await workspaces.listForPerson({ userId: person.id })).toEqual([
      {
        id: workspace?.id,
        name: 'Analytical Engines',
        role: 'owner',
        lastUsedAt: null,
      },
    ]);
  });

  it('creates neither the person nor the workspace when the membership fails', async () => {
    await FirstSetup.database().system.execute(
      sql`alter table workspace_member add constraint refuse_members check (false) not valid`,
    );

    try {
      const response = await FirstSetup.run();

      expect(response.ok).toBe(false);
      expect(
        await FirstSetup.database().system.select().from(userTable),
      ).toEqual([]);
      expect(
        await FirstSetup.database().system.select().from(workspaceTable),
      ).toEqual([]);
      expect(
        await FirstSetup.database().system.select().from(setupTokenTable),
      ).toHaveLength(1);
    } finally {
      await FirstSetup.database().system.execute(
        sql`alter table workspace_member drop constraint refuse_members`,
      );
    }
  });
});

describe('creating a service account of kind service', () => {
  it('has no bench id or agent name, a key that never expires, and no place among benches', async () => {
    const owner = await ServiceAccountOwner.signedIn();

    const created = await owner.create(artifactOrigin);

    expect(created.serviceAccount).toMatchObject({
      kind: 'service',
      benchId: null,
      agentName: null,
    });
    expect(created.apiKey.key.expiresAt).toBeNull();
    expect(
      await owner.harness.repository.findByBench({
        workspaceId: foundingWorkspaceId,
        benchId: 'artifact-origin',
      }),
    ).toBeNull();
  });
});

describe('a service account’s key on routes', () => {
  it('passes a route that takes any account, and is refused on agent routes', async () => {
    const owner = await ServiceAccountOwner.signedIn();
    const created = await owner.create({
      ...artifactOrigin,
      scopes: ['artifact:serve', 'heartbeat:write'],
    });
    const authentication = owner.authentication();
    const secret = created.apiKey.secret;
    const request = ServiceAccountOwner.requestWith(secret);

    await authentication.requireForAnyAccount('artifact:serve')(request);

    expect(authentication.caller(request).account).toEqual({ kind: 'service' });
    await expect(
      authentication.require('heartbeat:write')(
        ServiceAccountOwner.requestWith(secret),
      ),
    ).rejects.toMatchObject({
      statusCode: 403,
      code: 'SERVICE_ACCOUNT_REFUSED',
    });
    await expect(
      authentication.requireKey()(ServiceAccountOwner.requestWith(secret)),
    ).rejects.toMatchObject({ code: 'SERVICE_ACCOUNT_REFUSED' });
  });

  it('is never allowed to report as an agent', async () => {
    const owner = await ServiceAccountOwner.signedIn();
    const created = await owner.create(artifactOrigin);
    const caller = await owner.authenticate({ secret: created.apiKey.secret });

    expect(() =>
      AgentReporterGuard.check({ caller, reporterName: 'anyone' }),
    ).toThrowError(/service account/u);
  });
});

describe('editing a service account’s details', () => {
  it('changes the name, description, colour and scopes, and lists them', async () => {
    const owner = await ServiceAccountOwner.signedIn();
    const created = await owner.create(studioBench);

    const response = await owner.harness.updateAccount({
      cookie: owner.cookie,
      changes: {
        serviceAccountId: created.serviceAccount.id,
        name: 'Desk Mac',
        description: 'The machine at the desk',
        hue: 'rose',
        scopes: ['heartbeat:write'],
      },
    });

    expect(response.status).toBe(200);
    expect(await owner.accountIn(response)).toMatchObject({
      name: 'Desk Mac',
      description: 'The machine at the desk',
      hue: 'rose',
      scopes: ['heartbeat:write'],
      benchId: 'studio-mac',
      keys: [{ scopes: ['heartbeat:write'] }],
    });
    const listed = serviceAccountListSchema.parse(
      await (
        await owner.harness.get({
          path: '/service-accounts/list',
          cookie: owner.cookie,
        })
      ).json(),
    );
    expect(listed.serviceAccounts[0]?.name).toBe('Desk Mac');
  });

  it('keeps the colour when none is sent', async () => {
    const owner = await ServiceAccountOwner.signedIn();
    const created = await owner.create({ ...studioBench, hue: 'rose' });

    const response = await owner.edit({ created, changes: { name: 'Desk' } });

    expect((await owner.accountIn(response)).hue).toBe('rose');
  });

  it('answers 404 for another workspace’s account and 403 after the sign-in goes stale', async () => {
    const owner = await ServiceAccountOwner.signedIn();
    const created = await owner.create(studioBench);

    const stranger = await owner.harness.memberOfAnotherWorkspace();
    const refused = await owner.harness.updateAccount({
      cookie: stranger,
      changes: {
        serviceAccountId: created.serviceAccount.id,
        name: 'Mine now',
        description: 'Not yours',
        scopes: ['heartbeat:write'],
      },
    });
    owner.harness.ageSessions({ minutes: 60 });
    const stale = await owner.edit({ created, changes: { name: 'Desk' } });

    expect(refused.status).toBe(404);
    expect(stale.status).toBe(403);
  });
});

describe('editing a service account’s scopes', () => {
  it('gives an existing key a new scope at once, and takes a removed one away', async () => {
    const owner = await ServiceAccountOwner.signedIn();
    const created = await owner.create(artifactOrigin);
    const secret = created.apiKey.secret;
    await expect(
      owner.authenticate({ secret, scope: 'telemetry:write' }),
    ).rejects.toBeInstanceOf(ApiKeyScopeError);

    await owner.edit({
      created,
      changes: { scopes: ['artifact:serve', 'telemetry:write'] },
    });
    const allowed = await owner.authenticate({
      secret,
      scope: 'telemetry:write',
    });
    await owner.edit({ created, changes: { scopes: ['telemetry:write'] } });

    expect(allowed.scopes).toEqual(['artifact:serve', 'telemetry:write']);
    await expect(
      owner.authenticate({ secret, scope: 'artifact:serve' }),
    ).rejects.toBeInstanceOf(ApiKeyScopeError);
  });
});
