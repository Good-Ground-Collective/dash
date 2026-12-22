import { afterEach, describe, expect, it } from 'vitest';

import {
  adaId,
  graceId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { PushHarness } from '#src/push/__tests__/support/push-harness.ts';
import {
  adaPhoneId,
  gracePhoneId,
} from '#src/push/__tests__/support/push-ids.ts';

const token = 'ab12'.repeat(16);
const otherToken = 'cd34'.repeat(16);

const running: PushHarness[] = [];

class Served {
  static harness(props: ConstructorParameters<typeof PushHarness>[0] = {}) {
    const harness = new PushHarness(props);
    running.push(harness);
    return harness;
  }

  static async register(props: {
    harness: PushHarness;
    headers?: Record<string, string>;
    body: unknown;
  }) {
    return (await props.harness.start()).inject({
      method: 'PUT',
      url: '/api/push/apns',
      headers: { 'content-type': 'application/json', ...props.headers },
      payload: JSON.stringify(props.body),
    });
  }

  static async unregister(props: {
    harness: PushHarness;
    headers?: Record<string, string>;
  }) {
    return (await props.harness.start()).inject({
      method: 'DELETE',
      url: '/api/push/apns',
      headers: props.headers ?? {},
    });
  }
}

afterEach(async () => {
  await Promise.all(running.splice(0).map(async (harness) => harness.stop()));
});

describe('PUT /api/push/apns', () => {
  it('stores the calling device’s token and environment', async () => {
    const harness = Served.harness();

    const response = await Served.register({
      harness,
      headers: PushHarness.bearer(adaPhoneId),
      body: { token, environment: 'sandbox' },
    });

    expect(response.statusCode).toBe(204);
    expect(harness.apnsRegistrations.rows).toEqual([
      expect.objectContaining({
        deviceTokenId: adaPhoneId,
        userId: adaId,
        apnsToken: token,
        environment: 'sandbox',
      }),
    ]);
  });

  it('lowercases the token', async () => {
    const harness = Served.harness();

    await Served.register({
      harness,
      headers: PushHarness.bearer(adaPhoneId),
      body: { token: token.toUpperCase(), environment: 'production' },
    });

    expect(harness.apnsRegistrations.rows[0]?.apnsToken).toBe(token);
  });
});

describe('PUT /api/push/apns registering again', () => {
  it('keeps one row when the device registers again, with its new token', async () => {
    const harness = Served.harness();
    const headers = PushHarness.bearer(adaPhoneId);
    await Served.register({
      harness,
      headers,
      body: { token, environment: 'sandbox' },
    });

    await Served.register({
      harness,
      headers,
      body: { token: otherToken, environment: 'production' },
    });

    expect(harness.apnsRegistrations.rows).toEqual([
      expect.objectContaining({
        apnsToken: otherToken,
        environment: 'production',
      }),
    ]);
  });

  it('moves a token another device held to the calling device', async () => {
    const harness = Served.harness();
    await Served.register({
      harness,
      headers: PushHarness.bearer(adaPhoneId),
      body: { token, environment: 'sandbox' },
    });

    await Served.register({
      harness,
      headers: PushHarness.bearer(gracePhoneId),
      body: { token, environment: 'sandbox' },
    });

    expect(harness.apnsRegistrations.rows).toEqual([
      expect.objectContaining({ deviceTokenId: gracePhoneId, userId: graceId }),
    ]);
  });
});

describe('PUT /api/push/apns from a native app', () => {
  it('accepts a device bearer with no Origin', async () => {
    const harness = Served.harness({ stampsOrigin: false });

    const response = await Served.register({
      harness,
      headers: PushHarness.bearer(adaPhoneId),
      body: { token, environment: 'sandbox' },
    });

    expect(response.statusCode).toBe(204);
    expect(harness.apnsRegistrations.rows).toHaveLength(1);
  });

  it('refuses a text/plain body from a device bearer with 415', async () => {
    const harness = Served.harness({ stampsOrigin: false });

    const response = await (
      await harness.start()
    ).inject({
      method: 'PUT',
      url: '/api/push/apns',
      headers: {
        'content-type': 'text/plain',
        ...PushHarness.bearer(adaPhoneId),
      },
      payload: JSON.stringify({ token, environment: 'sandbox' }),
    });

    expect(response.statusCode).toBe(415);
    expect(harness.apnsRegistrations.rows).toEqual([]);
  });
});

describe('PUT /api/push/apns without Web Push', () => {
  it('works when Web Push is not configured', async () => {
    const harness = Served.harness({ configured: false });

    const response = await Served.register({
      harness,
      headers: PushHarness.bearer(adaPhoneId),
      body: { token, environment: 'sandbox' },
    });

    expect(response.statusCode).toBe(204);
  });
});

describe('PUT /api/push/apns refuses', () => {
  it('a caller without a device bearer', async () => {
    const harness = Served.harness();

    const response = await Served.register({
      harness,
      body: { token, environment: 'sandbox' },
    });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ code: 'DEVICE_TOKEN_REQUIRED' });
    expect(harness.apnsRegistrations.rows).toEqual([]);
  });

  it('a browser cookie in place of a bearer', async () => {
    const harness = Served.harness();

    const response = await Served.register({
      harness,
      headers: PushHarness.cookie(adaId),
      body: { token, environment: 'sandbox' },
    });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ code: 'DEVICE_TOKEN_REQUIRED' });
  });

  it.each([
    ['an empty token', { token: '', environment: 'sandbox' }],
    ['a non-hex token', { token: 'z'.repeat(64), environment: 'sandbox' }],
    [
      'a token that is too short',
      { token: 'ab'.repeat(8), environment: 'sandbox' },
    ],
    [
      'a token that is too long',
      { token: 'ab'.repeat(101), environment: 'sandbox' },
    ],
    ['an unknown environment', { token, environment: 'staging' }],
    ['no environment', { token }],
  ])('%s', async (_name, body) => {
    const harness = Served.harness();

    const response = await Served.register({
      harness,
      headers: PushHarness.bearer(adaPhoneId),
      body,
    });

    expect(response.statusCode).toBe(400);
    expect(harness.apnsRegistrations.rows).toEqual([]);
  });
});

describe('DELETE /api/push/apns', () => {
  it('removes the calling device’s registration and leaves another device’s', async () => {
    const harness = Served.harness();
    await Served.register({
      harness,
      headers: PushHarness.bearer(adaPhoneId),
      body: { token, environment: 'sandbox' },
    });
    await Served.register({
      harness,
      headers: PushHarness.bearer(gracePhoneId),
      body: { token: otherToken, environment: 'sandbox' },
    });

    const response = await Served.unregister({
      harness,
      headers: PushHarness.bearer(adaPhoneId),
    });

    expect(response.statusCode).toBe(204);
    expect(harness.apnsRegistrations.rows).toEqual([
      expect.objectContaining({ deviceTokenId: gracePhoneId }),
    ]);
  });

  it('answers 204 when the device has no registration, with Web Push off', async () => {
    const harness = Served.harness({ configured: false });

    const response = await Served.unregister({
      harness,
      headers: PushHarness.bearer(adaPhoneId),
    });

    expect(response.statusCode).toBe(204);
  });

  it('needs a device bearer', async () => {
    const harness = Served.harness();

    const response = await Served.unregister({
      harness,
      headers: PushHarness.cookie(adaId),
    });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ code: 'DEVICE_TOKEN_REQUIRED' });
  });
});
