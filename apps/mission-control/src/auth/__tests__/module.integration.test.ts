import type { FastifyRequest } from 'fastify';
import { describe, expect, it } from 'vitest';

import { AgentReporterGuard } from '#src/agents/services/agent-reporter-guard/agent-reporter-guard.ts';
import { ServiceAccountHarness } from '#src/auth/__tests__/support/service-account-harness.ts';
import {
  type CreatedServiceAccount,
  type NewServiceAccount,
  type ServiceAccountChanges,
  serviceAccountListSchema,
  serviceAccountSchema,
} from '#src/auth/contracts/service-account.ts';
import {
  type ApiKeyScope,
  selectableApiKeyScopeSchema,
} from '#src/auth/definitions/api-key-scopes/api-key-scopes.ts';
import { ApiKeyScopeError } from '#src/auth/errors.ts';
import { ApiKeyAuthentication } from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';

const studioBench: NewServiceAccount = {
  kind: 'bench',
  name: 'Studio Mac',
  benchId: 'studio-mac',
  description: 'The desk machine',
  scopes: ['heartbeat:write', 'telemetry:write'],
};

const artifactOrigin: NewServiceAccount = {
  kind: 'service',
  name: 'Artifact origin',
  description: 'Serves artifacts',
  scopes: ['artifact:serve'],
};

const ciAgent: NewServiceAccount = {
  kind: 'agent',
  name: 'CI reviewer',
  agentName: 'ci-reviewer',
  description: 'Runs in GitHub Actions',
  scopes: ['heartbeat:write'],
};

/** An owner signed in to the harness, editing accounts the way the Settings page does. */
class Owner {
  readonly harness = new ServiceAccountHarness();
  cookie = '';

  async create(account: NewServiceAccount): Promise<CreatedServiceAccount> {
    return this.harness.createAccount({ cookie: this.cookie, account });
  }

  async edit(props: {
    created: CreatedServiceAccount;
    changes: Partial<Omit<ServiceAccountChanges, 'serviceAccountId'>>;
  }): Promise<Response> {
    const { serviceAccount } = props.created;
    return this.harness.updateAccount({
      cookie: this.cookie,
      changes: {
        serviceAccountId: serviceAccount.id,
        name: serviceAccount.name,
        description: serviceAccount.description,
        scopes: selectableApiKeyScopeSchema.options.filter((scope) =>
          serviceAccount.scopes.includes(scope),
        ),
        ...props.changes,
      },
    });
  }

  async authenticate(props: { secret: string; scope?: ApiKeyScope }) {
    return this.harness.auth.serviceAccounts.authenticate({
      context: await this.harness.auth.identity.auth.$context,
      key: props.secret,
      scope: props.scope,
    });
  }

  async accountIn(response: Response) {
    return serviceAccountSchema.parse(await response.json());
  }

  authentication(): ApiKeyAuthentication {
    return new ApiKeyAuthentication({
      identity: this.harness.auth.identity,
      serviceAccounts: this.harness.auth.serviceAccounts,
    });
  }

  static async signedIn(): Promise<Owner> {
    const owner = new Owner();
    owner.cookie = await owner.harness.signIn();
    return owner;
  }

  static requestWith(secret: string): FastifyRequest {
    // SAFETY: the hooks read only `headers`, which this object supplies.
    return { headers: { authorization: `Bearer ${secret}` } } as FastifyRequest;
  }
}

describe('creating a service account of kind service', () => {
  it('has no bench id or agent name, a key that never expires, and no place among benches', async () => {
    const owner = await Owner.signedIn();

    const created = await owner.create(artifactOrigin);

    expect(created.serviceAccount).toMatchObject({
      kind: 'service',
      benchId: null,
      agentName: null,
    });
    expect(created.apiKey.key.expiresAt).toBeNull();
    expect(
      await owner.harness.repository.findByBench({
        benchId: 'artifact-origin',
      }),
    ).toBeNull();
  });
});

describe('a service account’s key on routes', () => {
  it('passes a route that takes any account, and is refused on agent routes', async () => {
    const owner = await Owner.signedIn();
    const created = await owner.create({
      ...artifactOrigin,
      scopes: ['artifact:serve', 'heartbeat:write'],
    });
    const authentication = owner.authentication();
    const secret = created.apiKey.secret;
    const request = Owner.requestWith(secret);

    await authentication.requireForAnyAccount('artifact:serve')(request);

    expect(authentication.caller(request).account).toEqual({ kind: 'service' });
    await expect(
      authentication.require('heartbeat:write')(Owner.requestWith(secret)),
    ).rejects.toMatchObject({
      statusCode: 403,
      code: 'SERVICE_ACCOUNT_REFUSED',
    });
    await expect(
      authentication.requireKey()(Owner.requestWith(secret)),
    ).rejects.toMatchObject({ code: 'SERVICE_ACCOUNT_REFUSED' });
  });

  it('is never allowed to report as an agent', async () => {
    const owner = await Owner.signedIn();
    const created = await owner.create(artifactOrigin);
    const caller = await owner.authenticate({ secret: created.apiKey.secret });

    expect(() =>
      AgentReporterGuard.check({ caller, reporterName: 'anyone' }),
    ).toThrowError(/service account/u);
  });
});

describe('editing a service account’s details', () => {
  it('changes the name, description, colour and scopes, and lists them', async () => {
    const owner = await Owner.signedIn();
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
    const owner = await Owner.signedIn();
    const created = await owner.create({ ...studioBench, hue: 'rose' });

    const response = await owner.edit({ created, changes: { name: 'Desk' } });

    expect((await owner.accountIn(response)).hue).toBe('rose');
  });

  it('answers 404 for someone else’s account and 403 after the sign-in goes stale', async () => {
    const owner = await Owner.signedIn();
    const created = await owner.create(studioBench);

    const stranger = await owner.harness.signIn({ email: 'eve@example.com' });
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
    const owner = await Owner.signedIn();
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

describe('turning a bench into a service', () => {
  it('keeps its key working and takes it out of the bench lookup', async () => {
    const owner = await Owner.signedIn();
    const created = await owner.create(studioBench);

    const response = await owner.edit({
      created,
      changes: { kind: 'service' },
    });

    expect(await owner.accountIn(response)).toMatchObject({
      kind: 'service',
      benchId: null,
      agentName: null,
      keys: [{ id: created.apiKey.key.id }],
    });
    const caller = await owner.authenticate({ secret: created.apiKey.secret });
    expect(caller.account).toEqual({ kind: 'service' });
    expect(
      await owner.harness.repository.findByBench({ benchId: 'studio-mac' }),
    ).toBeNull();
  });

  it('keeps the pairing-only scope on a bench edit, drops it on the change, and frees the bench id', async () => {
    const owner = await Owner.signedIn();
    const created = await owner.create(studioBench);
    await owner.harness.repository.updateScopes({
      id: created.serviceAccount.id,
      scopes: ['heartbeat:write', 'bench:harness-update'],
    });
    const changes = {
      scopes: ['heartbeat:write' as const, 'artifact:serve' as const],
    };

    const edited = await owner.edit({ created, changes });
    const converted = await owner.edit({
      created,
      changes: { ...changes, kind: 'service' },
    });
    const reused = await owner.harness.post({
      path: '/service-accounts/create',
      cookie: owner.cookie,
      body: studioBench,
    });

    expect((await owner.accountIn(edited)).scopes).toEqual([
      'heartbeat:write',
      'artifact:serve',
      'bench:harness-update',
    ]);
    expect((await owner.accountIn(converted)).scopes).toEqual([
      'artifact:serve',
    ]);
    expect(reused.status).toBe(200);
  });
});

describe('kind changes other than a bench becoming a service', () => {
  it.each([
    ['agent', 'service', ciAgent],
    ['agent', 'bench', ciAgent],
    ['service', 'bench', artifactOrigin],
  ] as const)(
    'refuses %s becoming %s with a clear error',
    async (from, to, account) => {
      const owner = await Owner.signedIn();
      const created = await owner.create(account);

      const response = await owner.harness.updateAccount({
        cookie: owner.cookie,
        changes: {
          serviceAccountId: created.serviceAccount.id,
          kind: to,
          name: account.name,
          description: account.description,
          scopes: account.scopes,
        },
      });

      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        code: 'SERVICE_ACCOUNT_KIND_CHANGE_REFUSED',
        message: expect.stringContaining(
          `${from === 'agent' ? 'An' : 'A'} ${from} account can't become a ${to} account`,
        ),
      });
    },
  );
});
