import { inspect } from 'node:util';

import {
  SiteAccessDeniedError,
  SiteCredentialsRejectedError,
  SiteUnavailableError,
} from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { JiraSitePermissionReader } from '#src/services/jira-site-permissions/jira-site-permission-reader.ts';

const site = 'example-synthetic.atlassian.net';
const appLogin = {
  site,
  baseUrl: 'https://api.atlassian.com/ex/jira/abc',
  accessToken: 'the-access-token',
};

const keys = [
  'BROWSE_PROJECTS',
  'CREATE_ISSUES',
  'EDIT_ISSUES',
  'ADD_COMMENTS',
  'TRANSITION_ISSUES',
  'MODIFY_REPORTER',
];

const jiraPropsSchema = z.object({
  reply: z.custom<() => Promise<Response>>(),
});

class Jira {
  readonly requests: { address: string; init: RequestInit }[] = [];
  readonly reader: JiraSitePermissionReader;

  constructor(props: z.input<typeof jiraPropsSchema>) {
    const { reply } = jiraPropsSchema.parse(props);
    this.reader = new JiraSitePermissionReader({
      fetch: async (address, init = {}) => {
        this.requests.push({ address: String(address), init });
        return reply();
      },
    });
  }

  static holding(held: readonly string[]): Jira {
    return new Jira({
      reply: async () =>
        Response.json({
          permissions: Object.fromEntries(
            keys.map((key) => [key, { havePermission: held.includes(key) }]),
          ),
        }),
    });
  }

  static answering(status: number, body: { permissions?: object } = {}): Jira {
    return new Jira({
      reply: async () => Response.json(body, { status }),
    });
  }
}

describe('JiraSitePermissionReader', () => {
  it('asks for the six permissions with a Bearer token and no redirect', async () => {
    const jira = Jira.holding(keys);

    const missing = await jira.reader.missing(appLogin);

    expect(missing).toEqual([]);
    expect(jira.requests[0]?.address).toBe(
      `${appLogin.baseUrl}/rest/api/3/mypermissions?permissions=${keys.join(',')}`,
    );
    expect(jira.requests[0]?.init).toMatchObject({
      redirect: 'manual',
      headers: { authorization: 'Bearer the-access-token' },
    });
  });

  it('reports what the account has in no project', async () => {
    const jira = Jira.holding(['BROWSE_PROJECTS', 'ADD_COMMENTS']);

    expect(await jira.reader.missing(appLogin)).toEqual([
      'create-issues',
      'edit-issues',
      'transition-issues',
      'modify-reporter',
    ]);
  });

  it('takes an email and API token too', async () => {
    const jira = Jira.holding(keys);

    await jira.reader.missing({ site, email: 'dev@example.com', token: 'x' });

    expect(jira.requests[0]?.address).toContain(
      `https://${site}/rest/api/3/mypermissions`,
    );
  });

  it.each([
    { status: 401, error: SiteCredentialsRejectedError },
    { status: 403, error: SiteAccessDeniedError },
    { status: 302, error: SiteUnavailableError },
    { status: 429, error: SiteUnavailableError },
    { status: 500, error: SiteUnavailableError },
  ])('reads a $status answer as $error.name', async ({ status, error }) => {
    await expect(
      Jira.answering(status).reader.missing(appLogin),
    ).rejects.toBeInstanceOf(error);
  });

  it('refuses an answer that leaves a permission out', async () => {
    await expect(
      Jira.answering(200, { permissions: {} }).reader.missing(appLogin),
    ).rejects.toBeInstanceOf(SiteUnavailableError);
  });

  it('keeps the token out of the error for a request that fails', async () => {
    const jira = new Jira({
      reply: async () =>
        Promise.reject(new TypeError('fetch failed: Bearer the-access-token')),
    });

    const error = await jira.reader.missing(appLogin).then(
      () => expect.fail('Expected a rejection'),
      (thrown: Error) => thrown,
    );

    expect(error).toBeInstanceOf(SiteUnavailableError);
    expect(inspect(error, { depth: Infinity })).not.toContain(
      appLogin.accessToken,
    );
  });
});

describe('JiraSitePermissionReader asking about administering the site', () => {
  it('asks for ADMINISTER alone', async () => {
    const jira = Jira.answering(200, {
      permissions: { ADMINISTER: { havePermission: true } },
    });

    await jira.reader.administers(appLogin);

    expect(jira.requests.map(({ address }) => address)).toEqual([
      `${appLogin.baseUrl}/rest/api/3/mypermissions?permissions=ADMINISTER`,
    ]);
  });

  it.each([true, false])('answers %s as Jira does', async (havePermission) => {
    const jira = Jira.answering(200, {
      permissions: { ADMINISTER: { havePermission } },
    });

    expect(await jira.reader.administers(appLogin)).toBe(havePermission);
  });

  it.each([
    { status: 200, error: SiteUnavailableError },
    { status: 401, error: SiteCredentialsRejectedError },
    { status: 403, error: SiteAccessDeniedError },
  ])(
    'reads a $status answer without ADMINISTER as $error.name',
    async ({ status, error }) => {
      await expect(
        Jira.answering(status).reader.administers(appLogin),
      ).rejects.toBeInstanceOf(error);
    },
  );
});
