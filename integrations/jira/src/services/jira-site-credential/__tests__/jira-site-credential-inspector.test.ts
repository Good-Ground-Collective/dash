import {
  SiteAccessDeniedError,
  SiteAccountNotFoundError,
  SiteCredentialsRejectedError,
  type SiteLogin,
  SiteNotFoundError,
  SiteUnavailableError,
} from '@dash/integrations-core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { jiraLogins } from '#src/__tests__/support/jira-logins.ts';
import { JiraSiteCredentialInspector } from '#src/services/jira-site-credential/jira-site-credential-inspector.ts';

const site = 'example-synthetic.atlassian.net';

const myself = {
  accountId: 'synthetic-account-1',
  displayName: 'Dev Example',
  active: true,
};

class Answers {
  static respond(response: Response) {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response);
    vi.stubGlobal('fetch', fetcher);
    return fetcher;
  }

  static status(status: number, body: Record<string, string | boolean> = {}) {
    return Answers.respond(Response.json(body, { status }));
  }

  static fail(error: Error) {
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockRejectedValue(error));
  }

  static inspect(login: SiteLogin, typed = site) {
    return new JiraSiteCredentialInspector().inspect({
      site: typed,
      ...login,
    });
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe.each(jiraLogins)(
  'JiraSiteCredentialInspector accepting a site with $kind',
  ({ login, addressFor, authorization }) => {
    it('asks Jira who the login acts as', async () => {
      const fetcher = Answers.status(200, myself);

      const account = await Answers.inspect(login);

      expect(account).toEqual({
        site: 'example-synthetic.atlassian.net',
        accountId: 'synthetic-account-1',
        accountName: 'Dev Example',
      });
      const [url, init] = fetcher.mock.calls[0] ?? [];
      expect(url).toBe(`${addressFor(site)}/rest/api/3/myself`);
      expect(init?.redirect).toBe('manual');
      expect(new Headers(init?.headers).get('authorization')).toBe(
        authorization,
      );
    });

    it.each([
      ['a bare name', 'example-synthetic'],
      [
        'a browser address',
        'https://Example-Synthetic.atlassian.net/jira/your-work',
      ],
    ])('reads %s as the site’s address', async (_label, typed) => {
      const fetcher = Answers.status(200, myself);

      const account = await Answers.inspect(login, typed);

      expect(account.site).toBe('example-synthetic.atlassian.net');
      expect(fetcher.mock.calls[0]?.[0]).toBe(
        `${addressFor(site)}/rest/api/3/myself`,
      );
    });
  },
);

describe.each(jiraLogins)(
  'JiraSiteCredentialInspector refusing the site with $kind',
  ({ login }) => {
    it('refuses an address outside Atlassian without sending the credentials anywhere', async () => {
      const fetcher = Answers.status(200, myself);

      await expect(
        Answers.inspect(login, 'https://example.com/example.atlassian.net'),
      ).rejects.toBeInstanceOf(SiteNotFoundError);
      expect(fetcher).not.toHaveBeenCalled();
    });

    it('reads a name that does not resolve as no such site', async () => {
      Answers.fail(
        new TypeError('fetch failed', {
          cause: Object.assign(new Error('getaddrinfo ENOTFOUND'), {
            code: 'ENOTFOUND',
          }),
        }),
      );

      await expect(Answers.inspect(login)).rejects.toBeInstanceOf(
        SiteNotFoundError,
      );
    });

    it('reads a 404 and a redirect as no such site', async () => {
      Answers.status(404);
      await expect(Answers.inspect(login)).rejects.toBeInstanceOf(
        SiteNotFoundError,
      );

      Answers.respond(
        new Response(null, {
          status: 302,
          headers: { location: 'https://example.com/login' },
        }),
      );
      await expect(Answers.inspect(login)).rejects.toBeInstanceOf(
        SiteNotFoundError,
      );
    });

    it.each([
      [404, true],
      [302, false],
    ])(
      'reads a %s as the account not found: %s',
      async (status, accountNotFound) => {
        Answers.respond(new Response(null, { status }));

        const error = await Answers.inspect(login).catch((caught) => caught);

        expect(error instanceof SiteAccountNotFoundError).toBe(accountNotFound);
      },
    );

    it('reads an answer that is not Jira’s as no such site', async () => {
      Answers.status(200, { hello: 'world' });
      await expect(Answers.inspect(login)).rejects.toBeInstanceOf(
        SiteNotFoundError,
      );

      Answers.respond(new Response('<html></html>', { status: 200 }));
      await expect(Answers.inspect(login)).rejects.toBeInstanceOf(
        SiteNotFoundError,
      );
    });
  },
);

describe.each(jiraLogins)(
  'JiraSiteCredentialInspector refusing the credentials with $kind',
  ({ login, secret }) => {
    it('reads 401 as refused credentials', async () => {
      Answers.status(401);

      await expect(Answers.inspect(login)).rejects.toBeInstanceOf(
        SiteCredentialsRejectedError,
      );
    });

    it('reads 403 and an inactive account as no Jira access', async () => {
      Answers.status(403);
      await expect(Answers.inspect(login)).rejects.toBeInstanceOf(
        SiteAccessDeniedError,
      );

      Answers.status(200, { ...myself, active: false });
      await expect(Answers.inspect(login)).rejects.toBeInstanceOf(
        SiteAccessDeniedError,
      );
    });

    it('says the site is unavailable for a server error or a timeout, which neither accepts nor refuses the token', async () => {
      Answers.status(503);
      await expect(Answers.inspect(login)).rejects.toBeInstanceOf(
        SiteUnavailableError,
      );

      Answers.fail(new DOMException('timed out', 'TimeoutError'));
      await expect(Answers.inspect(login)).rejects.toBeInstanceOf(
        SiteUnavailableError,
      );
    });

    it('never puts the token in an error', async () => {
      Answers.status(401);

      await expect(Answers.inspect(login)).rejects.toMatchObject({
        message: expect.not.stringContaining(secret),
      });
    });
  },
);

describe('JiraSiteCredentialInspector refusing an access token login unasked', () => {
  const { login } = jiraLogins[1];

  it.each([
    {
      refused: 'an address outside Atlassian',
      given: { ...login, baseUrl: 'https://evil-atlassian.net/ex/jira/cloud' },
      error: SiteNotFoundError,
    },
    {
      refused: 'a token that cannot be a header',
      given: { ...login, accessToken: 'synthetic\ntoken' },
      error: SiteCredentialsRejectedError,
    },
  ])('refuses $refused', async ({ given, error }) => {
    const fetcher = Answers.status(200, myself);

    await expect(Answers.inspect(given)).rejects.toBeInstanceOf(error);
    expect(fetcher).not.toHaveBeenCalled();
  });
});
