import { inspect } from 'node:util';

import {
  ClientCredentialsRefusedError,
  SignInAnswerUnexpectedError,
  SignInTimedOutError,
  SignInUnreachableError,
  SiteUnavailableError,
} from '@dash/integrations-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { AtlassianServiceAccountSignIn } from '#src/services/atlassian-oauth/atlassian-service-account-sign-in.ts';

const credentials = {
  clientId: 'the-client-id',
  clientSecret: 'the-client-secret',
};
const site = 'example-synthetic.atlassian.net';
const granted = { access_token: 'the-access-token', expires_in: 3600 };
const now = new Date('2026-11-26T12:00:00Z');

const atlassianPropsSchema = z.object({
  reply: z.custom<(init: RequestInit) => Promise<Response>>(),
  timeoutMs: z.number().optional(),
});

type AnswerBody = Readonly<Record<string, string | number>>;

class Atlassian {
  readonly requests: { address: string; init: RequestInit }[] = [];
  readonly signIn: AtlassianServiceAccountSignIn;

  constructor(props: z.input<typeof atlassianPropsSchema>) {
    const { reply, timeoutMs } = atlassianPropsSchema.parse(props);
    this.signIn = new AtlassianServiceAccountSignIn({
      timeoutMs,
      fetch: async (address, init = {}) => {
        this.requests.push({ address: String(address), init });
        return reply(init);
      },
    });
  }

  static answering(body: AnswerBody, status = 200): Atlassian {
    return new Atlassian({
      reply: async () => Response.json(body, { status }),
    });
  }

  static silent(): Atlassian {
    return new Atlassian({
      reply: async (init) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () =>
            reject(new DOMException('aborted', 'AbortError')),
          );
        }),
      timeoutMs: 5,
    });
  }

  static async rejection(pending: Promise<unknown>): Promise<Error> {
    return pending.then(
      () => expect.fail('Expected a rejection'),
      (error: Error) => error,
    );
  }

  /** Checks the error's text, stack, cause and every property. */
  static expectNoSecrets(error: Error): void {
    const shown = `${String(error)}\n${inspect(error, { depth: Infinity, showHidden: true })}`;
    expect(shown).not.toContain(credentials.clientSecret);
    expect(shown).not.toContain(granted.access_token);
    expect(error.cause).toBeUndefined();
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('AtlassianServiceAccountSignIn signIn', () => {
  it('posts the client credentials as a form, without following redirects', async () => {
    const atlassian = Atlassian.answering(granted);

    const grant = await atlassian.signIn.signIn(credentials);

    expect(grant).toEqual({
      accessToken: 'the-access-token',
      expiresAt: '2026-11-26T13:00:00.000Z',
    });
    expect(atlassian.requests).toHaveLength(1);
    expect(atlassian.requests[0]).toMatchObject({
      address: 'https://auth.atlassian.com/oauth/token',
      init: {
        method: 'POST',
        redirect: 'manual',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: 'grant_type=client_credentials&client_id=the-client-id&client_secret=the-client-secret',
      },
    });
  });

  it.each([
    { lifetime: 60, expiresAt: '2026-11-26T12:01:00.000Z' },
    { lifetime: 86_400, expiresAt: '2026-11-26T13:00:00.000Z' },
  ])(
    'reads a grant of $lifetime seconds as lasting at most an hour',
    async ({ lifetime, expiresAt }) => {
      const atlassian = Atlassian.answering({
        ...granted,
        expires_in: lifetime,
      });

      const grant = await atlassian.signIn.signIn(credentials);

      expect(grant.expiresAt).toBe(expiresAt);
    },
  );
});

describe('AtlassianServiceAccountSignIn signIn failing', () => {
  it.each([400, 401, 403, 404, 422])(
    'reads a %i answer as a refusal',
    async (status) => {
      const atlassian = Atlassian.answering(
        { error: 'the-client-secret' },
        status,
      );

      const error = await Atlassian.rejection(
        atlassian.signIn.signIn(credentials),
      );

      expect(error).toBeInstanceOf(ClientCredentialsRefusedError);
      Atlassian.expectNoSecrets(error);
    },
  );

  it.each([
    { answer: 'a redirect', status: 302, body: granted },
    { answer: 'a 408', status: 408, body: {} },
    { answer: 'a 429', status: 429, body: {} },
    { answer: 'a 500', status: 500, body: {} },
    { answer: 'a 200 with no token', status: 200, body: { expires_in: 5 } },
    {
      answer: 'a token no header can carry',
      status: 200,
      body: { ...granted, access_token: 'the access token' },
    },
  ])('reads $answer as unexpected, not refused', async ({ status, body }) => {
    const atlassian = Atlassian.answering(body, status);

    const error = await Atlassian.rejection(
      atlassian.signIn.signIn(credentials),
    );

    expect(error).toBeInstanceOf(SignInAnswerUnexpectedError);
    Atlassian.expectNoSecrets(error);
  });

  it('gives up on a slow answer', async () => {
    const error = await Atlassian.rejection(
      Atlassian.silent().signIn.signIn(credentials),
    );

    expect(error).toBeInstanceOf(SignInTimedOutError);
    Atlassian.expectNoSecrets(error);
  });

  it('reports a request that fails without keeping what it threw', async () => {
    const atlassian = new Atlassian({
      reply: async (init) =>
        Promise.reject(new TypeError(`fetch failed: ${String(init.body)}`)),
    });

    const error = await Atlassian.rejection(
      atlassian.signIn.signIn(credentials),
    );

    expect(error).toBeInstanceOf(SignInUnreachableError);
    Atlassian.expectNoSecrets(error);
  });
});

describe('AtlassianServiceAccountSignIn locate', () => {
  it('reads the cloud id from the site with no login', async () => {
    const atlassian = Atlassian.answering({ cloudId: 'abc-123' });

    const located = await atlassian.signIn.locate({ site });

    expect(located).toEqual({
      cloudId: 'abc-123',
      baseUrl: 'https://api.atlassian.com/ex/jira/abc-123',
    });
    expect(atlassian.requests[0]).toMatchObject({
      address: `https://${site}/_edge/tenant_info`,
      init: { method: 'GET', redirect: 'manual' },
    });
    expect(atlassian.requests[0]?.init.headers).toEqual({
      accept: 'application/json',
    });
  });

  it.each([
    { answer: 'a redirect', status: 302, body: { cloudId: 'abc' } },
    { answer: 'a 404', status: 404, body: {} },
    { answer: 'a 500', status: 500, body: {} },
    { answer: 'no cloud id', status: 200, body: {} },
    { answer: 'a cloud id with a path', status: 200, body: { cloudId: 'a/b' } },
  ])('gives no address for $answer', async ({ status, body }) => {
    const atlassian = Atlassian.answering(body, status);

    await expect(atlassian.signIn.locate({ site })).rejects.toBeInstanceOf(
      SiteUnavailableError,
    );
  });

  it('gives no address for a site that does not answer', async () => {
    await expect(
      Atlassian.silent().signIn.locate({ site }),
    ).rejects.toBeInstanceOf(SiteUnavailableError);
  });

  it('asks nothing of an address outside Atlassian', async () => {
    const atlassian = Atlassian.answering({ cloudId: 'abc' });

    await expect(
      atlassian.signIn.locate({ site: 'example.invalid' }),
    ).rejects.toBeInstanceOf(SiteUnavailableError);
    expect(atlassian.requests).toEqual([]);
  });
});
