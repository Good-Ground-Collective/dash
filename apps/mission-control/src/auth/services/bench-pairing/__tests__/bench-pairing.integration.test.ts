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

import { BenchPairingRefusedError } from '#src/auth/__tests__/support/bench-pairing/bench-pairing-client-errors.ts';
import { BenchPairingPerson } from '#src/auth/__tests__/support/bench-pairing/bench-pairing-person.ts';
import { BenchPairingStranger } from '#src/auth/__tests__/support/bench-pairing/bench-pairing-stranger.ts';
import { BenchPairingWorld } from '#src/auth/__tests__/support/bench-pairing/bench-pairing-world.ts';
import { passkeyWebOrigin } from '#src/auth/__tests__/support/passkey-identity.ts';
import { keyRequestWireSchema } from '#src/auth/contracts/bench-pairing.ts';
import { ApiKeyScopeError } from '#src/auth/errors.ts';

const databaseUrl = inject('databaseUrl');
let started: BenchPairingWorld | undefined;
let signedIn: BenchPairingPerson | undefined;

beforeAll(async () => {
  if (databaseUrl !== null) {
    started = await BenchPairingWorld.start({
      serverUrl: databaseUrl,
      name: 'dash_test_bench_pairing',
    });
  }
});

beforeEach(async () => {
  signedIn = await started?.signedInPerson();
});

afterAll(async () => {
  await started?.stop();
});

describe.skipIf(databaseUrl === null)('Pairing a bench', () => {
  it('gives a fresh machine a working key without the key ever being shown', async () => {
    const world = BenchPairingWorld.required(started);
    const person = BenchPairingPerson.required(signedIn);

    const { shown, paired } = await world.pairBench({
      person,
      benchId: 'mac-studio',
    });

    expect(shown).toEqual([
      expect.stringMatching(
        /^Open http:\/\/localhost:5173\/pair\?user_code=[A-Z2-9]{8}$/iu,
      ),
      expect.stringMatching(/^Code: [A-Z2-9]{4}-[A-Z2-9]{4}$/u),
      '... approved as bench "mac-studio"',
    ]);
    expect(shown.join('\n')).not.toContain(paired.apiKey);
    expect(paired).toMatchObject({
      benchId: 'mac-studio',
      scopes: ['heartbeat:write', 'telemetry:write'],
      rotated: false,
    });
    expect(paired.apiKey).toMatch(/^dash_dev_/u);
    expect(
      await world.heartbeat({
        key: paired.apiKey,
        reporterName: 'seth-laptop',
      }),
    ).toBe(201);
  });

  it('keeps no plaintext key anywhere in the database', async () => {
    const world = BenchPairingWorld.required(started);
    const person = BenchPairingPerson.required(signedIn);

    const { paired } = await world.pairBench({ person, benchId: 'mac-studio' });
    const stored = await world.database.system.execute(
      sql`select (select coalesce(string_agg(t::text, ' '), '') from apikey t) || (select coalesce(string_agg(t::text, ' '), '') from device_code t) as everything`,
    );

    expect(JSON.stringify(stored.rows)).not.toContain(paired.apiKey);
  });

  it('spends the code, so the person can’t claim it again', async () => {
    const world = BenchPairingWorld.required(started);
    const person = BenchPairingPerson.required(signedIn);
    const pairing = await world.startPairing();
    await person.approve({ userCode: pairing.userCode, benchId: 'mac-studio' });
    await pairing.outcome;

    const claimed = await person.claim(pairing.userCode);

    expect(claimed.status).toBe(404);
  });
});

describe.skipIf(databaseUrl === null)('Pairing a bench again', () => {
  it('revokes the old key and issues a new one on the same account', async () => {
    const world = BenchPairingWorld.required(started);
    const person = BenchPairingPerson.required(signedIn);
    const first = await world.pairBench({ person, benchId: 'mac-studio' });

    const second = await world.pairBench({ person, benchId: 'mac-studio' });

    expect(second.paired.rotated).toBe(true);
    expect(second.paired.apiKey).not.toBe(first.paired.apiKey);
    expect(
      await world.heartbeat({
        key: first.paired.apiKey,
        reporterName: 'seth-laptop',
      }),
    ).toBe(401);
    expect(
      await world.heartbeat({
        key: second.paired.apiKey,
        reporterName: 'seth-laptop',
      }),
    ).toBe(201);
    const counts = await world.database.system.execute(
      sql`select (select count(*)::int from service_profile where bench_id = 'mac-studio') as accounts, (select count(*)::int from apikey) as keys`,
    );
    expect(counts.rows).toEqual([{ accounts: 1, keys: 1 }]);
  });
});

describe.skipIf(databaseUrl === null)('The harness update permission', () => {
  it('is on the key only when it was ticked at approval', async () => {
    const world = BenchPairingWorld.required(started);
    const person = BenchPairingPerson.required(signedIn);

    const plain = await world.pairBench({ person, benchId: 'mac-studio' });
    const ticked = await world.pairBench({
      person,
      benchId: 'linux-box',
      harnessUpdate: true,
    });

    expect(plain.paired.scopes).not.toContain('bench:harness-update');
    await expect(
      world.authenticate({
        key: plain.paired.apiKey,
        scope: 'bench:harness-update',
      }),
    ).rejects.toBeInstanceOf(ApiKeyScopeError);
    expect(ticked.paired.scopes).toEqual([
      'heartbeat:write',
      'telemetry:write',
      'bench:harness-update',
    ]);
    await world.authenticate({
      key: ticked.paired.apiKey,
      scope: 'bench:harness-update',
    });
    await world.authenticate({
      key: ticked.paired.apiKey,
      scope: 'heartbeat:write',
    });
  });

  it('is dropped when the bench pairs again without it', async () => {
    const world = BenchPairingWorld.required(started);
    const person = BenchPairingPerson.required(signedIn);
    await world.pairBench({
      person,
      benchId: 'mac-studio',
      harnessUpdate: true,
    });

    const again = await world.pairBench({ person, benchId: 'mac-studio' });

    expect(again.paired.scopes).not.toContain('bench:harness-update');
    await expect(
      world.authenticate({
        key: again.paired.apiKey,
        scope: 'bench:harness-update',
      }),
    ).rejects.toBeInstanceOf(ApiKeyScopeError);
  });
});

describe.skipIf(databaseUrl === null)('The research task permission', () => {
  it('is on the key only when it was ticked at approval, and dropped on a plain re-pairing', async () => {
    const world = BenchPairingWorld.required(started);
    const person = BenchPairingPerson.required(signedIn);

    const plain = await world.pairBench({ person, benchId: 'mac-studio' });
    const ticked = await world.pairBench({
      person,
      benchId: 'linux-box',
      tasks: true,
    });

    expect(plain.paired.scopes).not.toContain('bench:tasks');
    await expect(
      world.authenticate({ key: plain.paired.apiKey, scope: 'bench:tasks' }),
    ).rejects.toBeInstanceOf(ApiKeyScopeError);
    expect(ticked.paired.scopes).toEqual([
      'heartbeat:write',
      'telemetry:write',
      'bench:tasks',
    ]);
    await world.authenticate({
      key: ticked.paired.apiKey,
      scope: 'bench:tasks',
    });

    const again = await world.pairBench({ person, benchId: 'linux-box' });
    expect(again.paired.scopes).not.toContain('bench:tasks');
  });
});

describe.skipIf(databaseUrl === null)(
  'Approving needs a fresh passkey sign-in',
  () => {
    it('fails on a session older than 15 minutes, and goes through after signing in again', async () => {
      const world = BenchPairingWorld.required(started);
      const person = BenchPairingPerson.required(signedIn);
      const pairing = await world.startPairing();
      await world.ageSessions({ minutes: 16 });

      const stale = await person.approve({
        userCode: pairing.userCode,
        benchId: 'mac-studio',
      });
      const signedInAgain = await person.signInAgain();
      const fresh = await person.approve({
        userCode: pairing.userCode,
        benchId: 'mac-studio',
      });

      expect(stale.status).toBe(403);
      expect(await stale.json()).toMatchObject({ code: 'SESSION_NOT_FRESH' });
      expect(signedInAgain.ok).toBe(true);
      expect(fresh.ok).toBe(true);
      expect((await pairing.outcome).benchId).toBe('mac-studio');
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'Approving without a fresh sign-in',
  () => {
    it('leaves the bench with no account and no key while approval is refused, and a denial ends the pairing', async () => {
      const world = BenchPairingWorld.required(started);
      const person = BenchPairingPerson.required(signedIn);
      const pairing = await world.startPairing();
      await world.ageSessions({ minutes: 16 });

      const stale = await person.approve({
        userCode: pairing.userCode,
        benchId: 'mac-studio',
      });
      const stored = await world.database.system.execute(
        sql`select (select count(*)::int from apikey) as keys, (select count(*)::int from service_profile) as accounts, (select status from device_code) as status`,
      );
      const denied = await person.deny(pairing.userCode);

      expect(stale.status).toBe(403);
      expect(stored.rows).toEqual([
        { keys: 0, accounts: 0, status: 'pending' },
      ]);
      expect(denied.ok).toBe(true);
      await expect(pairing.outcome).rejects.toMatchObject({
        reason: 'access_denied',
      });
    });

    it('can’t be bypassed through the device plugin’s own endpoints', async () => {
      const world = BenchPairingWorld.required(started);
      const person = BenchPairingPerson.required(signedIn);
      const pairing = await world.startPairing();
      const issued = await world.requestCode();
      await world.ageSessions({ minutes: 16 });

      const approve = await person.browser.post(
        '/device/approve',
        JSON.stringify({ userCode: pairing.userCode }),
      );
      const verify = await person.browser.get(
        `/device?user_code=${pairing.userCode}`,
      );
      const token = await person.browser.post(
        '/device/token',
        JSON.stringify(
          keyRequestWireSchema.parse({ deviceCode: issued.deviceCode }),
        ),
      );
      await person.signInAgain();
      await person.deny(pairing.userCode);

      expect([approve.status, verify.status, token.status]).toEqual([
        404, 404, 404,
      ]);
      await expect(pairing.outcome).rejects.toBeInstanceOf(
        BenchPairingRefusedError,
      );
    });
  },
);

describe.skipIf(databaseUrl === null)('Approving a code', () => {
  it('refuses an unknown code', async () => {
    const person = BenchPairingPerson.required(signedIn);

    const response = await person.approve({
      userCode: 'AAAA-AAAA',
      benchId: 'mac-studio',
    });

    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({
      code: 'BENCH_PAIRING_CODE_UNKNOWN',
    });
  });

  it('refuses a request without a session, and one from no origin before it looks for a session', async () => {
    const world = BenchPairingWorld.required(started);
    const pairing = await world.startPairing();
    const request = { userCode: pairing.userCode, benchId: 'mac-studio' };
    const { baseUrl } = world;

    const fromDash = new BenchPairingStranger({
      baseUrl,
      origin: passkeyWebOrigin,
    });
    const fromNowhere = new BenchPairingStranger({ baseUrl });

    expect((await fromDash.approve(request)).status).toBe(401);
    expect((await fromNowhere.approve(request)).status).toBe(403);
  });

  it('refuses a bench id that is not a slug', async () => {
    const world = BenchPairingWorld.required(started);
    const person = BenchPairingPerson.required(signedIn);
    const pairing = await world.startPairing();

    const response = await person.approve({
      userCode: pairing.userCode,
      benchId: 'mac studio/../x',
    });

    expect(response.status).toBe(400);
  });
});
