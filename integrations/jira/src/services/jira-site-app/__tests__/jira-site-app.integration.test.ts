import {
  SiteAppLoginRefusedError,
  SiteAppSiteUnansweredError,
} from '@dash/integrations-core';
import { beforeEach, describe, expect, it } from 'vitest';

import { FakeForge } from '#src/__tests__/support/fake-forge.ts';
import { JiraSiteApp } from '#src/services/jira-site-app/jira-site-app.ts';

const login = 'secret-login-text';
let forge: FakeForge;
let siteApp: JiraSiteApp;

beforeEach(async () => {
  forge = await FakeForge.create();
  siteApp = new JiraSiteApp({
    appId: FakeForge.APP_ID,
    environment: 'PRODUCTION',
    accountTimeoutMs: 50,
    fetch: forge.fetch,
  });
});

const asked = {
  baseUrl: 'https://example.atlassian.net/gateway/api/ex/jira/cloud-1',
  token: login,
};

describe('JiraSiteApp asking for the app’s account', () => {
  it('sends the login as a bearer, following no redirect, and answers the account', async () => {
    let sent: RequestInit | undefined;
    forge.myself = async (init) => {
      sent = init;
      return Response.json({ accountId: 'abc', displayName: 'Dash' });
    };

    await expect(siteApp.accountOf(asked)).resolves.toEqual({
      accountId: 'abc',
    });
    expect(sent).toMatchObject({
      redirect: 'manual',
      headers: { authorization: `Bearer ${login}` },
    });
  });

  it.each([401, 403])('reports a %i as a refused login', async (status) => {
    forge.myself = async () => new Response(login, { status });

    const error = await siteApp.accountOf(asked).then(
      () => new Error('resolved'),
      (caught: Error) => caught,
    );

    expect(error).toBeInstanceOf(SiteAppLoginRefusedError);
    expect(error.cause).toBeUndefined();
    expect(error.stack).not.toContain(login);
  });
});

describe('JiraSiteApp given no usable account answer', () => {
  it.each([
    [
      'a redirect',
      async () =>
        new Response(null, {
          status: 302,
          headers: { location: 'https://evil.example.com' },
        }),
    ],
    ['a server error', async () => new Response(login, { status: 502 })],
    ['a page that is not JSON', async () => new Response(login)],
    ['an answer without an account', async () => Response.json({ login })],
    [
      'a failed request that quotes the login',
      async () =>
        Promise.reject(
          new TypeError(`Bearer ${login} is an invalid header value`),
        ),
    ],
    [
      'no answer in time',
      async (init: RequestInit | undefined) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(init.signal?.reason);
          });
        }),
    ],
  ])('reports %s as unanswered', async (_title, myself) => {
    forge.myself = myself;

    const error = await siteApp.accountOf(asked).then(
      () => new Error('resolved'),
      (caught: Error) => caught,
    );

    expect(error).toBeInstanceOf(SiteAppSiteUnansweredError);
    expect(error.cause).toBeUndefined();
    expect(error.stack).not.toContain(login);
    expect(Object.keys(error)).toEqual(['name']);
  });
});
