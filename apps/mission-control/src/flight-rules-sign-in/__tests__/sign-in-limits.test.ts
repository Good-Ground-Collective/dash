import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { atlassianRefreshToken } from '#src/flight-rules-sign-in/__tests__/support/fake-atlassian-sign-in.ts';
import {
  atlassianCode,
  callerChallenge,
  ServedSignIn,
  signInPrivateHeaders,
  signInSettings,
} from '#src/flight-rules-sign-in/__tests__/support/served-sign-in.ts';
import { SealedSignInLogin } from '#src/flight-rules-sign-in/services/sign-in-login/sign-in-login.ts';

/** Issues logins without the calls of a sign-in, and renews them. */
class LoginRenewer {
  /** A login with an id of its own for each `index`. */
  static numbered(index: number): string {
    const logins = new SealedSignInLogin({
      secret: signInSettings.loginSecret,
    });
    return logins.issue({
      loginId: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
      appId: signInSettings.clientId,
      challenge: callerChallenge,
      refreshToken: atlassianRefreshToken,
    });
  }

  /** Renews `calls` times, ten for each login, and gives the statuses that came back. */
  static async renew(served: ServedSignIn, calls: number): Promise<number[]> {
    const statuses = new Set<number>();
    for (let call = 0; call < calls; call += 1) {
      const login = LoginRenewer.numbered(Math.floor(call / 10));
      statuses.add((await served.renew({ login })).statusCode);
    }
    return [...statuses];
  }
}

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
    expect(refused.headers).toMatchObject(signInPrivateHeaders);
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

describe('the flight-rules renewal limit per login', () => {
  it('allows 10 renewals in 15 minutes for a login id, across its renewed logins', async () => {
    let login = LoginRenewer.numbered(1);
    for (let call = 0; call < 10; call += 1) {
      const response = await served.renew({ login });
      expect(response.statusCode).toBe(200);
      login = response.json<{ login: string }>().login;
    }
    vi.advanceTimersByTime(5 * 60 * 1000);

    const refused = await served.renew({ login });

    expect(refused.statusCode).toBe(429);
    expect(refused.json()).toMatchObject({
      code: 'SIGN_IN_RATE_LIMITED',
      message: 'Too many renewals. Try again in 600 seconds.',
    });
    expect(refused.headers['retry-after']).toBe('600');
    expect(refused.headers).toMatchObject(signInPrivateHeaders);
    expect(served.atlassian.renewals).toHaveLength(10);
    const other = await served.renew({ login: LoginRenewer.numbered(2) });
    expect(other.statusCode).toBe(200);
    vi.advanceTimersByTime(10 * 60 * 1000);
    expect((await served.renew({ login })).statusCode).toBe(200);
  });

  it('counts no refused login', async () => {
    const login = LoginRenewer.numbered(0);
    for (let call = 0; call < 310; call += 1) {
      await served.renew({ login, verifier: 'w'.repeat(43) });
    }

    expect(await LoginRenewer.renew(served, 300)).toEqual([200]);
  });
});

describe('the flight-rules renewal limit overall', () => {
  it('allows 300 renewals a minute', async () => {
    expect(await LoginRenewer.renew(served, 300)).toEqual([200]);

    const refused = await served.renew({ login: LoginRenewer.numbered(30) });

    expect(refused.statusCode).toBe(429);
    expect(refused.headers['retry-after']).toBe('60');
    expect(served.atlassian.renewals).toHaveLength(300);
    vi.advanceTimersByTime(60_000);
    const later = await served.renew({ login: LoginRenewer.numbered(30) });
    expect(later.statusCode).toBe(200);
  });

  it('counts no call refused by the limit of one login', async () => {
    const login = LoginRenewer.numbered(100);
    for (let call = 0; call < 320; call += 1) {
      await served.renew({ login });
    }

    expect(await LoginRenewer.renew(served, 290)).toEqual([200]);
  });

  it('is not used up by full start, callback and token limits', async () => {
    const state = await served.startedState();
    for (let signIn = 0; signIn < 12; signIn += 1) {
      const ticket = await served.ticket();
      for (let call = 0; call < 5; call += 1) {
        await served.token({ ticket });
      }
    }
    const unused = await served.ticket();
    for (let call = 0; call < 120; call += 1) {
      await served.start();
      await served.callback({ state });
    }
    expect((await served.start()).statusCode).toBe(429);
    expect((await served.callback({ state })).statusCode).toBe(429);
    expect((await served.token({ ticket: unused })).statusCode).toBe(429);

    const renewed = await served.renew({ login: LoginRenewer.numbered(0) });

    expect(renewed.statusCode).toBe(200);
  });

  it('leaves start, callback and token open when it is full', async () => {
    await LoginRenewer.renew(served, 300);
    expect(
      (await served.renew({ login: LoginRenewer.numbered(30) })).statusCode,
    ).toBe(429);

    const signedIn = await served.token({ ticket: await served.ticket() });

    expect(signedIn.statusCode).toBe(200);
  });
});
