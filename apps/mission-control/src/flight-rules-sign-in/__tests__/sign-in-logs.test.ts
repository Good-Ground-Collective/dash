import {
  GrantRevokedError,
  SignInAnswerUnexpectedError,
  SignInTimedOutError,
  SignInUnreachableError,
} from '@dash/integrations-core';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  atlassianAccessToken,
  atlassianRefreshToken,
} from '#src/flight-rules-sign-in/__tests__/support/fake-atlassian-sign-in.ts';
import {
  atlassianCode,
  callerVerifier,
  ServedSignIn,
  signInPath,
  signInSettings,
} from '#src/flight-rules-sign-in/__tests__/support/served-sign-in.ts';

const logLineSchema = z.object({
  level: z.number(),
  msg: z.string(),
  errorName: z.string().optional(),
  status: z.number().optional(),
});

const running: ServedSignIn[] = [];

class SignInLogCheck {
  static served(props?: { settings: null }): ServedSignIn {
    const served = new ServedSignIn(props);
    running.push(served);
    return served;
  }

  static lines(served: ServedSignIn) {
    return served.log.lines.map((line) =>
      logLineSchema.parse(JSON.parse(line)),
    );
  }

  /** The secrets of a sign-in, and those the service was given or made. */
  static secrets(served: ServedSignIn, values: readonly string[]): string[] {
    return [
      atlassianCode,
      callerVerifier,
      atlassianAccessToken,
      atlassianRefreshToken,
      signInSettings.clientSecret,
      signInSettings.loginSecret,
      ...served.atlassian.exchanges.flatMap(({ codeVerifier }) =>
        codeVerifier === undefined ? [] : [codeVerifier],
      ),
      ...values,
    ];
  }

  static expectNoSecret(
    served: ServedSignIn,
    values: readonly string[] = [],
  ): void {
    const text = served.log.text();
    expect(text).not.toBe('');
    for (const secret of SignInLogCheck.secrets(served, values)) {
      expect(text).not.toContain(secret);
    }
  }
}

afterEach(async () => {
  await Promise.all(running.splice(0).map(async (served) => served.stop()));
});

describe('the flight-rules sign-in logs', () => {
  it('hold no secret after a sign-in and its refusals', async () => {
    const served = SignInLogCheck.served();
    const ticket = await served.ticket();

    const answer = await served.token({ ticket });
    await served.token({ ticket, verifier: `${callerVerifier}wrong` });
    await served.token({ ticket: `${ticket}x` });
    await served.callback({ state: 'junk', code: atlassianCode });
    await served.start({ port: atlassianCode });

    SignInLogCheck.expectNoSecret(served, [
      ticket,
      answer.json<{ login: string }>().login,
    ]);
  });

  it.each([
    ['malformed JSON', 'application/json', '{"ticket":"TICKET'],
    ['an oversized body', 'application/json', `TICKET${'x'.repeat(33 * 1024)}`],
    ['an unknown media type', 'application/xml', 'TICKET'],
    ['a text body', 'text/plain', 'TICKET'],
  ])('hold no secret after %s', async (_name, type, body) => {
    const served = SignInLogCheck.served();
    const ticket = await served.ticket();
    const app = await served.server();

    await app.inject({
      method: 'POST',
      url: `${signInPath}/token`,
      headers: { 'content-type': type },
      payload: body.replace('TICKET', ticket),
    });

    SignInLogCheck.expectNoSecret(served, [ticket]);
  });

  it.each([
    ['a refused code', new GrantRevokedError({ provider: 'jira' })],
    ['a timeout', new SignInTimedOutError({ provider: 'jira' })],
    ['no connection', new SignInUnreachableError({ provider: 'jira' })],
    [
      'an unexpected answer',
      new SignInAnswerUnexpectedError({ provider: 'jira', status: 500 }),
    ],
    ['an unexpected throw', new TypeError(`leaked ${atlassianCode}`)],
  ])('hold no secret after %s', async (_name, failure) => {
    const served = SignInLogCheck.served();
    served.atlassian.failure = failure;
    const ticket = await served.ticket();

    await served.token({ ticket });

    SignInLogCheck.expectNoSecret(served, [ticket]);
  });
});

describe('the flight-rules sign-in log lines', () => {
  it('give the operator the class and status of an Atlassian failure', async () => {
    const served = SignInLogCheck.served();
    served.atlassian.failure = new SignInAnswerUnexpectedError({
      provider: 'jira',
      status: 503,
    });

    await served.token({ ticket: await served.ticket() });

    expect(
      SignInLogCheck.lines(served).filter(({ level }) => level >= 40),
    ).toEqual([
      {
        level: 40,
        msg: 'Jira sign-in: Atlassian gave no login',
        errorName: 'SignInAnswerUnexpectedError',
        status: 503,
      },
    ]);
  });

  it('name only the class of an unexpected error, answered 500', async () => {
    const served = SignInLogCheck.served();
    served.atlassian.failure = new TypeError(`leaked ${atlassianCode}`);

    const response = await served.token({ ticket: await served.ticket() });

    expect(response.statusCode).toBe(500);
    expect(response.json()).toMatchObject({ code: 'INTERNAL_ERROR' });
    expect(
      SignInLogCheck.lines(served).filter(({ level }) => level >= 40),
    ).toEqual([
      { level: 50, msg: 'Jira sign-in failed', errorName: 'TypeError' },
    ]);
  });

  it.each([
    ['with the service off', { settings: null }, 'GET', 'callback'],
    ['for a wrong method', undefined, 'POST', 'callback'],
    ['for a mistyped path', undefined, 'GET', 'callbak'],
  ] as const)(
    'hold no query string of an unserved address %s',
    async (_name, props, method, route) => {
      const served = SignInLogCheck.served(props);
      const app = await served.server();

      const response = await app.inject({
        method,
        url: `${signInPath}/${route}?code=${atlassianCode}`,
      });

      expect(response.statusCode).toBe(404);
      expect(response.body).not.toContain(atlassianCode);
      SignInLogCheck.expectNoSecret(served);
    },
  );
});
