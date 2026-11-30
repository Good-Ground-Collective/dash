import {
  SiteAccessDeniedError,
  SiteCredentialsRejectedError,
  SiteNotFoundError,
  SiteUnavailableError,
} from '@dash/integrations-core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { JiraSiteCredentialInspector } from '#src/services/jira-site-credential/jira-site-credential-inspector.ts';

const credentials = {
  site: 'example-synthetic.atlassian.net',
  email: 'dev@example.com',
  token: 'synthetic-token-abcd',
};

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

  static inspect() {
    return new JiraSiteCredentialInspector().inspect(credentials);
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('JiraSiteCredentialInspector accepting a site', () => {
  it('asks the site who the email and token act as, over Basic authentication', async () => {
    const fetcher = Answers.status(200, myself);

    const account = await Answers.inspect();

    expect(account).toEqual({
      site: 'example-synthetic.atlassian.net',
      accountId: 'synthetic-account-1',
      accountName: 'Dev Example',
    });
    const [url, init] = fetcher.mock.calls[0] ?? [];
    expect(url).toBe(
      'https://example-synthetic.atlassian.net/rest/api/3/myself',
    );
    expect(init?.redirect).toBe('manual');
    expect(new Headers(init?.headers).get('authorization')).toBe(
      `Basic ${Buffer.from('dev@example.com:synthetic-token-abcd').toString('base64')}`,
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

    const account = await new JiraSiteCredentialInspector().inspect({
      ...credentials,
      site: typed,
    });

    expect(account.site).toBe('example-synthetic.atlassian.net');
    expect(fetcher.mock.calls[0]?.[0]).toBe(
      'https://example-synthetic.atlassian.net/rest/api/3/myself',
    );
  });
});

describe('JiraSiteCredentialInspector refusing the site', () => {
  it('refuses an address outside Atlassian without sending the credentials anywhere', async () => {
    const fetcher = Answers.status(200, myself);

    await expect(
      new JiraSiteCredentialInspector().inspect({
        ...credentials,
        site: 'https://example.com/example.atlassian.net',
      }),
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

    await expect(Answers.inspect()).rejects.toBeInstanceOf(SiteNotFoundError);
  });

  it('reads a 404 and a redirect as no such site', async () => {
    Answers.status(404);
    await expect(Answers.inspect()).rejects.toBeInstanceOf(SiteNotFoundError);

    Answers.respond(
      new Response(null, {
        status: 302,
        headers: { location: 'https://example.com/login' },
      }),
    );
    await expect(Answers.inspect()).rejects.toBeInstanceOf(SiteNotFoundError);
  });

  it('reads an answer that is not Jira’s as no such site', async () => {
    Answers.status(200, { hello: 'world' });
    await expect(Answers.inspect()).rejects.toBeInstanceOf(SiteNotFoundError);

    Answers.respond(new Response('<html></html>', { status: 200 }));
    await expect(Answers.inspect()).rejects.toBeInstanceOf(SiteNotFoundError);
  });
});

describe('JiraSiteCredentialInspector refusing the credentials', () => {
  it('reads 401 as refused credentials', async () => {
    Answers.status(401);

    await expect(Answers.inspect()).rejects.toBeInstanceOf(
      SiteCredentialsRejectedError,
    );
  });

  it('reads 403 and an inactive account as no Jira access', async () => {
    Answers.status(403);
    await expect(Answers.inspect()).rejects.toBeInstanceOf(
      SiteAccessDeniedError,
    );

    Answers.status(200, { ...myself, active: false });
    await expect(Answers.inspect()).rejects.toBeInstanceOf(
      SiteAccessDeniedError,
    );
  });

  it('says the site is unavailable for a server error or a timeout, which neither accepts nor refuses the token', async () => {
    Answers.status(503);
    await expect(Answers.inspect()).rejects.toBeInstanceOf(
      SiteUnavailableError,
    );

    Answers.fail(new DOMException('timed out', 'TimeoutError'));
    await expect(Answers.inspect()).rejects.toBeInstanceOf(
      SiteUnavailableError,
    );
  });

  it('never puts the token in an error', async () => {
    Answers.status(401);

    await expect(Answers.inspect()).rejects.toMatchObject({
      message: expect.not.stringContaining(credentials.token),
    });
  });
});
