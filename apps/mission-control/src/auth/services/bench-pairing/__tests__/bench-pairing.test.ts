import { describe, expect, it } from 'vitest';

import { ServiceAccountHarness } from '#src/auth/__tests__/support/service-account-harness.ts';
import {
  codeRequestWireSchema,
  deviceFlowRefusalSchema,
  keyRequestWireSchema,
} from '#src/auth/contracts/bench-pairing.ts';

describe('OwnedBenchPairing claiming', () => {
  it('lets only the first person to claim a code decide it', async () => {
    const harness = new ServiceAccountHarness();
    const ada = await harness.signIn();
    const grace = await harness.signIn({ email: 'grace@example.com' });
    const { userCode } = await harness.requestBenchCode();

    const first = await harness.post({
      path: '/bench-pairing/claim',
      body: { userCode },
      cookie: ada,
    });
    const second = await harness.post({
      path: '/bench-pairing/claim',
      body: { userCode },
      cookie: grace,
    });
    const approved = await harness.post({
      path: '/bench-pairing/approve',
      cookie: grace,
      body: { userCode, benchId: 'mac-studio' },
    });

    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({
      userCode: `${userCode.slice(0, 4)}-${userCode.slice(4)}`,
      status: 'pending',
    });
    expect(second.status).toBe(404);
    expect(approved.status).toBe(404);
    expect(await approved.json()).toMatchObject({
      code: 'BENCH_PAIRING_CODE_UNKNOWN',
    });
  });
});

describe('OwnedBenchPairing claiming a typed code', () => {
  it('reads a code in any case, with or without the dash', async () => {
    const harness = new ServiceAccountHarness();
    const cookie = await harness.signIn();
    const { userCode } = await harness.requestBenchCode();
    const typed = `${userCode.slice(0, 4)}-${userCode.slice(4)}`.toLowerCase();

    const response = await harness.post({
      path: '/bench-pairing/claim',
      body: { userCode: typed },
      cookie,
    });

    expect(response.status).toBe(200);
  });

  it('says a code has expired', async () => {
    const harness = new ServiceAccountHarness();
    const cookie = await harness.signIn();
    const { userCode } = await harness.requestBenchCode();
    const [stored] = harness.tables.deviceCode;
    if (stored !== undefined) {
      stored.expiresAt = new Date(Date.now() - 1000);
    }

    const response = await harness.post({
      path: '/bench-pairing/claim',
      body: { userCode },
      cookie,
    });

    expect(response.status).toBe(410);
    expect(await response.json()).toMatchObject({
      code: 'BENCH_PAIRING_CODE_EXPIRED',
    });
  });
});

describe('OwnedBenchPairing approving', () => {
  it('refuses a bench id another person’s account already holds', async () => {
    const harness = new ServiceAccountHarness();
    const ada = await harness.signIn();
    const grace = await harness.signIn({ email: 'grace@example.com' });
    await harness.createAccount({
      cookie: grace,
      account: {
        kind: 'bench',
        name: 'Studio Mac',
        benchId: 'mac-studio',
        description: 'The desk machine',
        scopes: ['heartbeat:write'],
      },
    });
    const { userCode } = await harness.requestBenchCode();

    const response = await harness.post({
      path: '/bench-pairing/approve',
      cookie: ada,
      body: { userCode, benchId: 'mac-studio' },
    });

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      code: 'SERVICE_ACCOUNT_TAKEN',
    });
  });

  it('refuses a service principal’s session', async () => {
    const harness = new ServiceAccountHarness();
    await harness.signIn();
    const { userCode } = await harness.requestBenchCode();
    const principal = crypto.randomUUID();
    harness.repository.addPrincipal({ id: principal, kind: 'service' });
    const cookie = await harness.forgeSession({ userId: principal });

    const response = await harness.post({
      path: '/bench-pairing/approve',
      cookie,
      body: { userCode, benchId: 'mac-studio' },
    });

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      code: 'SERVICE_PRINCIPAL_FORBIDDEN',
    });
  });

  it('refuses a code that was already decided', async () => {
    const harness = new ServiceAccountHarness();
    const cookie = await harness.signIn();
    const { userCode } = await harness.requestBenchCode();
    const body = { userCode, benchId: 'mac-studio' };
    await harness.post({ path: '/bench-pairing/approve', cookie, body });

    const again = await harness.post({
      path: '/bench-pairing/approve',
      cookie,
      body,
    });

    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({
      code: 'BENCH_PAIRING_ALREADY_DECIDED',
    });
  });
});

describe('OwnedBenchPairing redeeming', () => {
  it('keeps answering authorization_pending until the code is approved', async () => {
    const harness = new ServiceAccountHarness();
    const cookie = await harness.signIn();
    const { deviceCode } = await harness.requestBenchCode();

    const response = await harness.post({
      path: '/bench-pairing/key',
      cookie,
      body: keyRequestWireSchema.parse({ deviceCode }),
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: 'authorization_pending',
    });
  });

  it('never exchanges a bench code for a web session', async () => {
    const harness = new ServiceAccountHarness();
    const cookie = await harness.signIn();
    const { userCode, deviceCode } = await harness.requestBenchCode();
    await harness.post({
      path: '/bench-pairing/approve',
      cookie,
      body: { userCode, benchId: 'mac-studio' },
    });

    const exchange = harness.exchangeDeviceCode({
      body: keyRequestWireSchema.parse({ deviceCode }),
    });

    await expect(exchange).rejects.toMatchObject({
      status: 'BAD_REQUEST',
      body: { error: 'invalid_request' },
    });
    expect(harness.tables.session).toHaveLength(1);
  });
});

describe('OwnedBenchPairing code requests', () => {
  it('answers a code only to the daemon client', async () => {
    const harness = new ServiceAccountHarness();
    const cookie = await harness.signIn();

    const response = await harness.post({
      path: '/device/code',
      cookie,
      body: codeRequestWireSchema.parse({ clientId: 'some-other-client' }),
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: 'invalid_client' });
  });

  it('refuses a code request that names a person, and stores no code', async () => {
    const harness = new ServiceAccountHarness();
    const cookie = await harness.signIn();

    const response = await harness.post({
      path: '/device/code',
      cookie,
      body: codeRequestWireSchema.parse({ userId: crypto.randomUUID() }),
    });
    const unbound = await harness.post({
      path: '/device/code',
      cookie,
      body: codeRequestWireSchema.parse({}),
    });

    expect(response.status).toBe(400);
    expect(deviceFlowRefusalSchema.parse(await response.json())).toMatchObject({
      error: 'invalid_request',
      errorDescription: expect.any(String),
    });
    expect(unbound.status).toBe(200);
    expect(harness.tables.deviceCode).toHaveLength(1);
  });

  it('clears expired codes when a new one is requested', async () => {
    const harness = new ServiceAccountHarness();
    await harness.signIn();
    const stale = await harness.requestBenchCode();
    const [row] = harness.tables.deviceCode;
    if (row !== undefined) {
      row.expiresAt = new Date(Date.now() - 1000);
    }

    const fresh = await harness.requestBenchCode();

    expect(harness.tables.deviceCode).toHaveLength(1);
    expect(harness.tables.deviceCode).toMatchObject([
      { userCode: fresh.userCode },
    ]);
    expect(fresh.userCode).not.toBe(stale.userCode);
  });
});

describe('OwnedBenchPairing a bench id taken after approval', () => {
  it('answers access_denied and issues no key when another person took the bench id after approval', async () => {
    const harness = new ServiceAccountHarness();
    const ada = await harness.signIn();
    const grace = await harness.signIn({ email: 'grace@example.com' });
    const { userCode, deviceCode } = await harness.requestBenchCode();
    await harness.post({
      path: '/bench-pairing/approve',
      cookie: ada,
      body: { userCode, benchId: 'mac-studio' },
    });
    await harness.createAccount({
      cookie: grace,
      account: {
        kind: 'bench',
        name: 'Mac Studio',
        benchId: 'mac-studio',
        description: 'Grace’s bench',
        scopes: ['heartbeat:write'],
      },
    });

    const response = await harness.post({
      path: '/bench-pairing/key',
      cookie: ada,
      body: keyRequestWireSchema.parse({ deviceCode }),
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: 'access_denied' });
    expect(harness.tables.deviceCode).toHaveLength(1);
    expect(harness.tables.apikey).toHaveLength(1);
  });
});

describe('OwnedBenchPairing an approver who has left the workspace', () => {
  it('answers access_denied and creates no account or key once the approver is no longer a member', async () => {
    const harness = new ServiceAccountHarness();
    const ada = await harness.signIn();
    const { userCode, deviceCode } = await harness.requestBenchCode();
    await harness.post({
      path: '/bench-pairing/approve',
      cookie: ada,
      body: { userCode, benchId: 'mac-studio' },
    });
    const people = harness.tables.user.length;
    harness.tables.workspaceMember.splice(0);

    const response = await harness.post({
      path: '/bench-pairing/key',
      cookie: ada,
      body: keyRequestWireSchema.parse({ deviceCode }),
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: 'access_denied' });
    expect(harness.tables.user).toHaveLength(people);
    expect(harness.tables.apikey).toHaveLength(0);
    expect(harness.tables.deviceCode).toHaveLength(1);
  });

  it('gives a current member the key', async () => {
    const harness = new ServiceAccountHarness();
    const ada = await harness.signIn();
    const { userCode, deviceCode } = await harness.requestBenchCode();
    await harness.post({
      path: '/bench-pairing/approve',
      cookie: ada,
      body: { userCode, benchId: 'mac-studio' },
    });

    const response = await harness.post({
      path: '/bench-pairing/key',
      cookie: ada,
      body: keyRequestWireSchema.parse({ deviceCode }),
    });

    expect(response.status).toBe(200);
    expect(harness.tables.apikey).toHaveLength(1);
  });
});
