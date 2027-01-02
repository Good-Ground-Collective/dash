import { inspect } from 'node:util';

import { describe, expect, it, vi } from 'vitest';

import { jiraClients } from '#src/__tests__/support/jira-clients.ts';
import { appAddress, jiraLogins } from '#src/__tests__/support/jira-logins.ts';
import { jiraBaseUrlSchema } from '#src/contracts/jira-connection.ts';

const site = 'example.atlassian.net';

class Jira {
  /** Answers each request a client makes with the least it can read. */
  static answering() {
    return vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/myself')) {
        return Response.json({ accountId: 'a', displayName: 'Ada Example' });
      }
      return Response.json(
        url.endsWith('/field') ? [] : { issues: [], isLast: true },
      );
    });
  }

  static async failureOf(asked: Promise<object>): Promise<Error> {
    const failure = await asked.then(
      () => null,
      (error: Error) => error,
    );
    if (failure === null) {
      throw new Error('Expected the call to fail');
    }
    return failure;
  }

  /** Everything an error holds: its text, its properties and its chain of causes. */
  static everythingIn(error: Error): string {
    return inspect(error, { depth: Infinity, showHidden: true });
  }
}

describe.each(jiraClients)('$client signing in', ({ ask, sends }) => {
  it.each(jiraLogins)(
    'sends exactly these requests with $kind',
    async ({ login, addressFor, authorization, redirectPolicy }) => {
      const fetcher = Jira.answering();

      await ask({ site, login, fetch: fetcher });

      expect(fetcher.mock.calls).toStrictEqual(
        sends.map((sent) => [
          `${addressFor(site)}${sent.path}`,
          {
            ...sent.init,
            headers: {
              authorization,
              accept: 'application/json',
              ...('contentType' in sent && {
                'content-type': sent.contentType,
              }),
            },
            ...redirectPolicy,
          },
        ]),
      );
    },
  );
});

describe.each(jiraClients)('$client failing', ({ ask }) => {
  it.each([
    {
      failure: 'no answer',
      fetcher: () =>
        vi.fn<typeof fetch>().mockRejectedValue(new TypeError('fetch failed')),
    },
    {
      failure: 'a server error',
      fetcher: () =>
        vi.fn<typeof fetch>(async () => new Response('{}', { status: 500 })),
    },
    {
      failure: 'a redirect',
      fetcher: () =>
        vi.fn<typeof fetch>(
          async () =>
            new Response(null, {
              status: 302,
              headers: { location: 'https://example.com/elsewhere' },
            }),
        ),
    },
  ])(
    'names the site and holds no access token after $failure',
    async ({ fetcher }) => {
      const { login, secret } = jiraLogins[1];
      const fetch = fetcher();

      const error = await Jira.failureOf(ask({ site, login, fetch }));

      expect(error.message).toContain(site);
      expect(error.message).not.toContain('api.atlassian.com');
      expect(Jira.everythingIn(error)).not.toContain(secret);
      expect(fetch).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    {
      refused: 'a token that cannot be a header',
      login: { baseUrl: appAddress, accessToken: 'synthetic-secret\nsecond' },
    },
    {
      refused: 'an address outside Atlassian',
      login: {
        baseUrl: 'https://api.atlassian.com.evil.test/ex/jira/cloud',
        accessToken: 'synthetic-secret',
      },
    },
  ])('sends nothing for $refused', async ({ login }) => {
    const fetcher = Jira.answering();

    const error = await Jira.failureOf(ask({ site, login, fetch: fetcher }));

    expect(fetcher).not.toHaveBeenCalled();
    expect(Jira.everythingIn(error)).not.toContain('synthetic-secret');
  });
});

describe('jiraBaseUrlSchema', () => {
  it.each([
    'https://api.atlassian.com/ex/jira/synthetic-cloud-id',
    'https://example.atlassian.net/gateway/api/ex/jira/synthetic-cloud-id',
  ])('keeps the path of %s', (address) => {
    expect(jiraBaseUrlSchema.parse(address)).toBe(address);
  });

  it('drops a trailing slash', () => {
    expect(
      jiraBaseUrlSchema.parse('https://api.atlassian.com/ex/jira/cloud/'),
    ).toBe('https://api.atlassian.com/ex/jira/cloud');
  });

  it.each([
    ['http', 'http://api.atlassian.com/ex/jira/cloud'],
    ['a longer host', 'https://api.atlassian.com.evil.test/ex/jira/cloud'],
    ['a lookalike domain', 'https://evil-atlassian.net/ex/jira/cloud'],
    ['another Atlassian domain', 'https://api.atlassian.io/ex/jira/cloud'],
    ['user info', 'https://user@api.atlassian.com/ex/jira/cloud'],
    ['a host hidden as user info', 'https://api.atlassian.com@evil.test/'],
    ['a port', 'https://api.atlassian.com:8443/ex/jira/cloud'],
    ['the default port', 'https://api.atlassian.com:443/ex/jira/cloud'],
    ['a query', 'https://api.atlassian.com/ex/jira/cloud?a=b'],
    ['a fragment', 'https://api.atlassian.com/ex/jira/cloud#a'],
    ['a backslash', 'https://api.atlassian.com\\@evil.test/'],
    ['a newline', 'https://api.atlassian.com/ex\njira'],
  ])('refuses %s', (_, address) => {
    expect(jiraBaseUrlSchema.safeParse(address).success).toBe(false);
  });
});
