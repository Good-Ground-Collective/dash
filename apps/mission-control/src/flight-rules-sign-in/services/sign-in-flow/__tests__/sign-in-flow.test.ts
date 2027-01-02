import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  atlassianCode,
  ServedSignIn,
} from '#src/flight-rules-sign-in/__tests__/support/served-sign-in.ts';

const privateHeaders = {
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
};

let served = new ServedSignIn();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  served = new ServedSignIn();
});

afterEach(async () => {
  await served.stop();
  vi.useRealTimers();
});

describe('the flight-rules sign-in limits', () => {
  it('allows 120 starts a minute, not counting refused ones, and says when to try again', async () => {
    for (let call = 0; call < 130; call += 1) {
      await served.start({ port: '1' });
    }
    for (let call = 0; call < 120; call += 1) {
      expect((await served.start()).statusCode).toBe(302);
    }
    vi.advanceTimersByTime(15_000);

    const refused = await served.start();

    expect(refused.statusCode).toBe(429);
    expect(refused.headers['retry-after']).toBe('45');
    expect(refused.headers).toMatchObject(privateHeaders);
    vi.advanceTimersByTime(45_000);
    expect((await served.start()).statusCode).toBe(302);
  });

  it('allows 120 callbacks a minute, not counting states it did not sign', async () => {
    const state = await served.startedState();
    for (let call = 0; call < 130; call += 1) {
      await served.callback({ state: 'junk', code: atlassianCode });
    }
    for (let call = 0; call < 120; call += 1) {
      expect((await served.callback({ state })).statusCode).toBe(302);
    }

    const refused = await served.callback({ state });

    expect(refused.statusCode).toBe(429);
    expect(refused.headers['retry-after']).toBe('60');
  });

  it('allows 60 token calls a minute, not counting junk', async () => {
    for (let call = 0; call < 70; call += 1) {
      await served.token({ ticket: 'junk' });
    }
    for (let signIn = 0; signIn < 12; signIn += 1) {
      const ticket = await served.ticket();
      for (let call = 0; call < 5; call += 1) {
        expect((await served.token({ ticket })).statusCode).toBe(200);
      }
    }

    const refused = await served.token({ ticket: await served.ticket() });

    expect(refused.statusCode).toBe(429);
    expect(refused.json()).toMatchObject({ code: 'SIGN_IN_RATE_LIMITED' });
    expect(refused.headers['retry-after']).toBe('60');
    expect(served.atlassian.exchanges).toHaveLength(60);
  });
});

describe('the flight-rules sign-in limit per sign-in', () => {
  it('allows 5 exchanges for one sign-in, across replayed callbacks and later minutes', async () => {
    const state = await served.startedState();
    const first = await served.ticketFor(state);
    for (let call = 0; call < 5; call += 1) {
      await served.token({ ticket: first });
    }
    vi.advanceTimersByTime(9 * 60 * 1000);

    const replayed = await served.token({
      ticket: await served.ticketFor(state),
    });

    expect(replayed.statusCode).toBe(429);
    expect(replayed.headers['retry-after']).toBe(String(3 * 60));
    expect(served.atlassian.exchanges).toHaveLength(5);
  });

  it('counts no refused call against the overall limit', async () => {
    const ticket = await served.ticket();
    for (let call = 0; call < 70; call += 1) {
      await served.token({ ticket });
    }

    const other = await served.token({ ticket: await served.ticket() });

    expect(other.statusCode).toBe(200);
  });
});
