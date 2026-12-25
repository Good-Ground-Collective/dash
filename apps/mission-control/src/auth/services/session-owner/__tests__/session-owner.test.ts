import { describe, expect, it } from 'vitest';

import { ServiceAccountHarness } from '#src/auth/__tests__/support/service-account-harness.ts';
import { keyRequestWireSchema } from '#src/auth/contracts/bench-pairing.ts';
import type { NewServiceAccount } from '#src/auth/contracts/service-account.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const studioBench: NewServiceAccount = {
  kind: 'bench',
  name: 'Studio Mac',
  benchId: 'studio-mac',
  description: 'The desk machine',
  scopes: ['heartbeat:write'],
};

describe('a service account’s workspace', () => {
  it('is its creator’s active workspace, which its caller acts in', async () => {
    const harness = new ServiceAccountHarness();
    const cookie = await harness.signIn();

    const created = await harness.createAccount({
      cookie,
      account: studioBench,
    });

    await expect(
      harness.auth.serviceAccounts.authenticate({
        context: await harness.auth.identity.auth.$context,
        key: created.apiKey.secret,
      }),
    ).resolves.toMatchObject({ workspaceId: foundingWorkspaceId });
  });

  it('can’t be had by a person in no workspace', async () => {
    const harness = new ServiceAccountHarness();
    const cookie = await harness.signIn({ inNoWorkspace: true });

    const response = await harness.post({
      path: '/service-accounts/create',
      cookie,
      body: studioBench,
    });

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      code: 'NO_ACTIVE_WORKSPACE',
    });
    expect(harness.repository.principals.size).toBe(0);
  });

  it('can’t be had by a person who has left the workspace their session names', async () => {
    const harness = new ServiceAccountHarness();
    const cookie = await harness.signIn();
    harness.tables.workspaceMember.splice(0);

    const response = await harness.post({
      path: '/service-accounts/create',
      cookie,
      body: studioBench,
    });

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      code: 'NO_ACTIVE_WORKSPACE',
    });
    expect(harness.repository.principals.size).toBe(0);
  });
});

describe('a paired bench’s workspace', () => {
  it('is that of the person who approved it', async () => {
    const harness = new ServiceAccountHarness();
    const cookie = await harness.signIn();
    const { userCode, deviceCode } = await harness.requestBenchCode();
    await harness.post({
      path: '/bench-pairing/approve',
      cookie,
      body: { userCode, benchId: 'mac-studio' },
    });

    const collected = await harness.post({
      path: '/bench-pairing/key',
      cookie: '',
      body: keyRequestWireSchema.parse({ deviceCode }),
    });

    expect(collected.status).toBe(200);
    await expect(
      harness.repository.findByBench({
        workspaceId: foundingWorkspaceId,
        benchId: 'mac-studio',
      }),
    ).resolves.toMatchObject({ workspaceId: foundingWorkspaceId });
  });

  it('can’t be approved by a person in no workspace', async () => {
    const harness = new ServiceAccountHarness();
    const cookie = await harness.signIn({ inNoWorkspace: true });
    const { userCode } = await harness.requestBenchCode();

    const response = await harness.post({
      path: '/bench-pairing/approve',
      cookie,
      body: { userCode, benchId: 'mac-studio' },
    });

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      code: 'NO_ACTIVE_WORKSPACE',
    });
  });

  it('can’t be approved by a person who has left the workspace their session names', async () => {
    const harness = new ServiceAccountHarness();
    const cookie = await harness.signIn();
    const { userCode } = await harness.requestBenchCode();
    harness.tables.workspaceMember.splice(0);

    const response = await harness.post({
      path: '/bench-pairing/approve',
      cookie,
      body: { userCode, benchId: 'mac-studio' },
    });

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      code: 'NO_ACTIVE_WORKSPACE',
    });
  });
});
