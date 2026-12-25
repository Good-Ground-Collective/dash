import { describe, expect, it } from 'vitest';

import {
  ServiceAccountOwner,
  studioBench,
  artifactOrigin,
  ciAgent,
} from '#src/auth/__tests__/support/service-account-owner.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

describe('turning a bench into a service', () => {
  it('keeps its key working and takes it out of the bench lookup', async () => {
    const owner = await ServiceAccountOwner.signedIn();
    const created = await owner.create(studioBench);

    const response = await owner.edit({
      created,
      changes: { kind: 'service', scopes: ['artifact:serve'] },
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
      await owner.harness.repository.findByBench({
        workspaceId: foundingWorkspaceId,
        benchId: 'studio-mac',
      }),
    ).toBeNull();
  });
});

describe('the scopes of a bench turning into a service', () => {
  it('keeps the pairing-only scope on a bench edit, drops it on the change, and frees the bench id', async () => {
    const owner = await ServiceAccountOwner.signedIn();
    const created = await owner.create(studioBench);
    await owner.harness.repository.updateScopes({
      id: created.serviceAccount.id,
      scopes: ['heartbeat:write', 'telemetry:write', 'bench:harness-update'],
    });
    const changes = {
      scopes: [
        'heartbeat:write' as const,
        'telemetry:write' as const,
        'artifact:serve' as const,
      ],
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
      'telemetry:write',
      'artifact:serve',
      'bench:harness-update',
    ]);
    expect((await owner.accountIn(converted)).scopes).toEqual([
      'artifact:serve',
    ]);
    expect(reused.status).toBe(200);
  });
});

describe('a bench that would be left with no scopes', () => {
  it('refuses the change, leaving the bench as it was, when only bench-only scopes would be chosen', async () => {
    const owner = await ServiceAccountOwner.signedIn();
    const created = await owner.create(studioBench);

    const response = await owner.harness.updateAccount({
      cookie: owner.cookie,
      changes: {
        serviceAccountId: created.serviceAccount.id,
        kind: 'service',
        name: studioBench.name,
        description: studioBench.description,
        scopes: ['heartbeat:write', 'telemetry:write'],
      },
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: 'SERVICE_ACCOUNT_SCOPES_REQUIRED',
    });
    expect(
      await owner.harness.repository.findByBench({
        workspaceId: foundingWorkspaceId,
        benchId: 'studio-mac',
      }),
    ).toMatchObject({
      id: created.serviceAccount.id,
      scopes: studioBench.scopes,
    });
  });
});

describe('kind changes other than a bench becoming a service', () => {
  it.each([
    ['agent', 'service', ciAgent],
    ['agent', 'bench', ciAgent],
    ['bench', 'agent', studioBench],
    ['service', 'bench', artifactOrigin],
  ] as const)(
    'refuses %s becoming %s with a clear error',
    async (from, to, account) => {
      const owner = await ServiceAccountOwner.signedIn();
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
          `${from === 'agent' ? 'An' : 'A'} ${from} account can't become ${to === 'agent' ? 'an' : 'a'} ${to} account`,
        ),
      });
    },
  );
});
