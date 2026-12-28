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

import { DeviceSignInPerson } from '#src/auth/__tests__/support/device-sign-in/device-sign-in-person.ts';
import { DeviceSignInWorld } from '#src/auth/__tests__/support/device-sign-in/device-sign-in-world.ts';
import {
  deviceListResponseSchema,
  mintDeviceTokenResponseSchema,
} from '#src/auth/contracts/device-sign-in.ts';

const databaseUrl = inject('databaseUrl');
let started: DeviceSignInWorld | undefined;
let signedIn: DeviceSignInPerson | undefined;

beforeAll(async () => {
  if (databaseUrl !== null) {
    started = await DeviceSignInWorld.start({
      serverUrl: databaseUrl,
      name: 'dash_test_device_sign_in',
    });
  }
});

beforeEach(async () => {
  signedIn = await started?.signedInPerson();
});

afterAll(async () => {
  await started?.stop();
});

describe.skipIf(databaseUrl === null)('Signing a phone in natively', () => {
  it('turns a passkey sign-in into a bearer that works until the phone signs out', async () => {
    const world = DeviceSignInWorld.required(started);
    const person = DeviceSignInPerson.required(signedIn);
    const phone = person.phone();

    const signedInResponse = await phone.signIn();
    const sessionsBefore = await world.sessionCount();
    const minted = await phone.mint({ name: 'Seth’s iPhone' });
    const { token, device } = mintDeviceTokenResponseSchema.parse(
      await minted.json(),
    );

    expect(signedInResponse.status).toBe(200);
    expect(minted.status).toBe(200);
    expect(minted.headers.get('cache-control')).toBe('no-store');
    expect(minted.headers.get('pragma')).toBe('no-cache');
    expect(token).toMatch(/^dash_device_/u);
    expect(device).toMatchObject({ name: 'Seth’s iPhone', platform: 'ios' });
    expect(await world.sessionCount()).toBe(sessionsBefore - 1);
    expect(phone.holdsSessionCookie()).toBe(false);
    expect((await phone.mint({ name: 'Again' })).status).toBe(401);
    expect((await phone.saveTimeZone({ token })).status).toBe(200);
  });

  it('starts the phone in the workspace setup created', async () => {
    const world = DeviceSignInWorld.required(started);
    const phone = DeviceSignInPerson.required(signedIn).phone();
    await phone.signIn();

    await phone.mint({ name: 'Seth’s iPhone' });
    const stored = await world.database.system.execute(
      sql`select d.active_workspace_id = m.workspace_id as same from device_token d join workspace_member m on m.user_id = d.user_id`,
    );

    expect(stored.rows).toEqual([{ same: true }]);
  });
});

describe.skipIf(databaseUrl === null)('Signing a phone out', () => {
  it('works with its bearer alone, once', async () => {
    const person = DeviceSignInPerson.required(signedIn);
    const phone = person.phone();
    await phone.signIn();
    const { token } = mintDeviceTokenResponseSchema.parse(
      await (await phone.mint({ name: 'Seth’s iPhone' })).json(),
    );

    const left = await phone.signOut({ token });
    const leftAgain = await phone.signOut({ token });

    expect(left.status).toBe(200);
    expect(await left.json()).toEqual({ success: true });
    expect(leftAgain.status).toBe(401);
    expect((await phone.saveTimeZone({ token })).status).toBe(401);
  });

  it('refuses to sign out without a device token', async () => {
    const person = DeviceSignInPerson.required(signedIn);

    const missing = await person.phone().signOut({ token: null });
    const unknown = await person
      .phone()
      .signOut({ token: 'dash_device_neverissued' });

    expect(missing.status).toBe(401);
    expect(unknown.status).toBe(401);
  });
});

describe.skipIf(databaseUrl === null)('Minting a device token', () => {
  it('refuses a sign-in older than five minutes', async () => {
    const world = DeviceSignInWorld.required(started);
    const person = DeviceSignInPerson.required(signedIn);
    const phone = person.phone();
    await phone.signIn();
    await world.ageSessions({ minutes: 6 });

    const stale = await phone.mint({ name: 'Seth’s iPhone' });

    expect(stale.status).toBe(403);
    expect(await stale.json()).toMatchObject({ code: 'SESSION_NOT_FRESH' });
  });

  it('keeps no plaintext token anywhere in the database', async () => {
    const world = DeviceSignInWorld.required(started);
    const person = DeviceSignInPerson.required(signedIn);
    const phone = person.phone();
    await phone.signIn();
    const { token } = mintDeviceTokenResponseSchema.parse(
      await (await phone.mint({ name: 'Seth’s iPhone' })).json(),
    );

    const stored = await world.everythingStored();

    expect(stored).toContain('dash_device_');
    expect(stored).not.toContain(token);
    expect(stored).not.toContain(token.slice('dash_device_'.length));
  });

  it('refuses a mint without an Origin header', async () => {
    const world = DeviceSignInWorld.required(started);
    const person = DeviceSignInPerson.required(signedIn);
    const phone = person.phone();
    await phone.signIn();

    const refused = await phone.mintWithoutOrigin({ name: 'No origin' });

    expect(refused.status).toBe(403);
    expect(await world.deviceCount()).toBe(0);
  });

  describe('Minting twice at once', () => {
    it('gives one sign-in exactly one device', async () => {
      const person = DeviceSignInPerson.required(signedIn);
      const phone = person.phone();
      await phone.signIn();

      const responses = await Promise.all([
        phone.mint({ name: 'First' }),
        phone.mint({ name: 'Second' }),
      ]);
      await person.browser.signIn();
      const listed = deviceListResponseSchema.parse(
        await (await person.browser.get('/device-tokens/list')).json(),
      );

      expect(responses.map((response) => response.status).sort()).toEqual([
        200, 401,
      ]);
      expect(listed.devices).toHaveLength(1);
    });
  });
});

describe.skipIf(databaseUrl === null)('Managing devices from the web', () => {
  it('lists devices oldest first without hashes, and revokes one by id', async () => {
    const person = DeviceSignInPerson.required(signedIn);
    const first = person.phone();
    await first.signIn();
    const firstMinted = mintDeviceTokenResponseSchema.parse(
      await (await first.mint({ name: 'Old phone' })).json(),
    );
    const second = person.phone();
    await second.signIn();
    const secondMinted = mintDeviceTokenResponseSchema.parse(
      await (await second.mint({ name: 'New phone' })).json(),
    );
    await person.browser.signIn();

    const listed = await person.browser.get('/device-tokens/list');
    const listedBody: unknown = await listed.json();
    const { devices } = deviceListResponseSchema.parse(listedBody);
    const revoked = await person.browser.post(
      '/device-tokens/revoke',
      JSON.stringify({ deviceId: secondMinted.device.id }),
    );
    const revokedAgain = await person.browser.post(
      '/device-tokens/revoke',
      JSON.stringify({ deviceId: secondMinted.device.id }),
    );
    const unknown = await person.browser.post(
      '/device-tokens/revoke',
      JSON.stringify({ deviceId: crypto.randomUUID() }),
    );

    expect(devices.map((device) => device.name)).toEqual([
      'Old phone',
      'New phone',
    ]);
    expect(JSON.stringify(listedBody)).not.toMatch(/hash/iu);
    expect(revoked.status).toBe(200);
    expect(await revoked.json()).toEqual({ success: true });
    expect(revokedAgain.status).toBe(404);
    expect(await revokedAgain.json()).toMatchObject({
      code: 'DEVICE_NOT_FOUND',
    });
    expect(unknown.status).toBe(404);
    expect(
      (await first.saveTimeZone({ token: firstMinted.token })).status,
    ).toBe(200);
    expect(
      (await second.saveTimeZone({ token: secondMinted.token })).status,
    ).toBe(401);
  });
});

describe.skipIf(databaseUrl === null)('Revoking a device', () => {
  it('needs a sign-in under fifteen minutes old', async () => {
    const world = DeviceSignInWorld.required(started);
    const person = DeviceSignInPerson.required(signedIn);
    const phone = person.phone();
    await phone.signIn();
    const { device } = mintDeviceTokenResponseSchema.parse(
      await (await phone.mint({ name: 'Seth’s iPhone' })).json(),
    );
    await person.browser.signIn();
    await world.ageSessions({ minutes: 16 });

    const stale = await person.browser.post(
      '/device-tokens/revoke',
      JSON.stringify({ deviceId: device.id }),
    );

    expect(stale.status).toBe(403);
    expect(await stale.json()).toMatchObject({ code: 'SESSION_NOT_FRESH' });
  });

  it('needs a cookie session to list', async () => {
    const world = DeviceSignInWorld.required(started);

    const response = await fetch(
      new URL('/api/auth/device-tokens/list', world.baseUrl),
    );

    expect(response.status).toBe(401);
  });
});
