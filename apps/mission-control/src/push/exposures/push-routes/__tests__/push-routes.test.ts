import { afterEach, describe, expect, it } from 'vitest';

import {
  harnessPublicKey,
  PushHarness,
} from '#src/push/__tests__/support/push-harness.ts';
import {
  adaId,
  graceId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';

const endpoint = 'https://push.example.com/send/abc123';
const keys = {
  p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA',
  auth: 'tBHItJI5svbpez7KI4CCXg',
};

const running: PushHarness[] = [];

class Served {
  static harness(props: ConstructorParameters<typeof PushHarness>[0] = {}) {
    const harness = new PushHarness(props);
    running.push(harness);
    return harness;
  }

  static async subscribe(props: {
    harness: PushHarness;
    userId: string | null;
    body: unknown;
  }) {
    return (await props.harness.start()).inject({
      method: 'POST',
      url: '/api/push/subscriptions',
      headers: Served.headers(props.userId),
      payload: JSON.stringify(props.body),
    });
  }

  static async unsubscribe(props: {
    harness: PushHarness;
    userId: string | null;
    body: unknown;
  }) {
    return (await props.harness.start()).inject({
      method: 'DELETE',
      url: '/api/push/subscriptions',
      headers: Served.headers(props.userId),
      payload: JSON.stringify(props.body),
    });
  }

  private static headers(userId: string | null) {
    if (userId === null) {
      return { 'content-type': 'application/json' };
    }
    return {
      'content-type': 'application/json',
      cookie: PushHarness.cookie(userId).cookie,
    };
  }
}

afterEach(async () => {
  await Promise.all(running.splice(0).map(async (harness) => harness.stop()));
});

describe('GET /api/push/public-key', () => {
  it('answers a signed-in person with the VAPID public key', async () => {
    const harness = Served.harness();

    const response = await (
      await harness.start()
    ).inject({
      url: '/api/push/public-key',
      headers: PushHarness.cookie(adaId),
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ publicKey: harnessPublicKey });
  });

  it('needs a signed-in person', async () => {
    const harness = Served.harness();

    const response = await (
      await harness.start()
    ).inject({ url: '/api/push/public-key' });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ code: 'SIGN_IN_REQUIRED' });
  });

  it('says push is off when it is not configured', async () => {
    const harness = Served.harness({ configured: false });

    const response = await (
      await harness.start()
    ).inject({
      url: '/api/push/public-key',
      headers: PushHarness.cookie(adaId),
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ code: 'PUSH_NOT_CONFIGURED' });
  });
});

describe('POST /api/push/subscriptions when it stores', () => {
  it('stores the browser for the signed-in person', async () => {
    const harness = Served.harness();

    const response = await Served.subscribe({
      harness,
      userId: adaId,
      body: { endpoint, expirationTime: null, keys },
    });

    expect(response.statusCode).toBe(204);
    expect(harness.subscriptions.rows).toEqual([
      expect.objectContaining({ userId: adaId, endpoint, ...keys }),
    ]);
  });

  it('keeps one row when the same browser subscribes again, with its new keys', async () => {
    const harness = Served.harness();
    await Served.subscribe({
      harness,
      userId: adaId,
      body: { endpoint, keys },
    });

    const response = await Served.subscribe({
      harness,
      userId: adaId,
      body: { endpoint, keys: { ...keys, auth: 'rotatedAuthSecret' } },
    });

    expect(response.statusCode).toBe(204);
    expect(harness.subscriptions.rows).toEqual([
      expect.objectContaining({ endpoint, auth: 'rotatedAuthSecret' }),
    ]);
  });

  it('needs a signed-in person', async () => {
    const harness = Served.harness();

    const response = await Served.subscribe({
      harness,
      userId: null,
      body: { endpoint, keys },
    });

    expect(response.statusCode).toBe(401);
    expect(harness.subscriptions.rows).toEqual([]);
  });
});

describe('POST /api/push/subscriptions when it refuses', () => {
  it.each([
    ['a plain-http endpoint', { endpoint: 'http://push.example.com/x', keys }],
    ['a missing key', { endpoint, keys: { p256dh: keys.p256dh } }],
    ['no endpoint', { keys }],
    ['an endpoint that is not a URL', { endpoint: 'not a url', keys }],
  ])('rejects %s', async (_label, body) => {
    const harness = Served.harness();

    const response = await Served.subscribe({ harness, userId: adaId, body });

    expect(response.statusCode).toBe(400);
    expect(harness.subscriptions.rows).toEqual([]);
  });

  it('answers 409 when push is not configured', async () => {
    const harness = Served.harness({ configured: false });

    const response = await Served.subscribe({
      harness,
      userId: adaId,
      body: { endpoint, keys },
    });

    expect(response.statusCode).toBe(409);
    expect(harness.subscriptions.rows).toEqual([]);
  });
});

describe('DELETE /api/push/subscriptions', () => {
  it('removes the signed-in person’s browser', async () => {
    const harness = Served.harness();
    await Served.subscribe({
      harness,
      userId: adaId,
      body: { endpoint, keys },
    });

    const response = await Served.unsubscribe({
      harness,
      userId: adaId,
      body: { endpoint },
    });

    expect(response.statusCode).toBe(204);
    expect(harness.subscriptions.rows).toEqual([]);
  });

  it('answers the same when the browser was not subscribed', async () => {
    const harness = Served.harness();

    const response = await Served.unsubscribe({
      harness,
      userId: adaId,
      body: { endpoint },
    });

    expect(response.statusCode).toBe(204);
  });

  it('leaves another person’s browser alone', async () => {
    const harness = Served.harness();
    await Served.subscribe({
      harness,
      userId: adaId,
      body: { endpoint, keys },
    });

    await Served.unsubscribe({ harness, userId: graceId, body: { endpoint } });

    expect(harness.subscriptions.endpointsOf(adaId)).toEqual([endpoint]);
  });

  it('needs a signed-in person', async () => {
    const harness = Served.harness();
    await Served.subscribe({
      harness,
      userId: adaId,
      body: { endpoint, keys },
    });

    const response = await Served.unsubscribe({
      harness,
      userId: null,
      body: { endpoint },
    });

    expect(response.statusCode).toBe(401);
    expect(harness.subscriptions.endpointsOf(adaId)).toEqual([endpoint]);
  });
});
