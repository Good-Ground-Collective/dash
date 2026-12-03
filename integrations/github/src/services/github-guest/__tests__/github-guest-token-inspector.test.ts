import {
  GuestOrganizationNotFoundError,
  GuestTokenForbiddenByOrganizationError,
  GuestTokenRejectedError,
  GuestTokenScopesMissingError,
  GuestTokenSsoRequiredError,
  GuestTokenUnavailableError,
} from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import {
  AcmeWidgetsOrganization,
  token,
} from '#src/services/github-guest/__tests__/support/acme-widgets-organization.ts';
import { storefront } from '#src/services/github-guest/__tests__/support/guest-github-payloads.ts';

describe('GithubGuestTokenInspector what the token may do', () => {
  it('reports a classic token with repo and read:org that reaches the organization, with who it acts as and when it expires', async () => {
    const acme = new AcmeWidgetsOrganization();

    expect(await acme.inspect()).toEqual({
      viewerLogin: 'ada-example',
      organization: {
        externalId: '4242',
        login: 'acme-widgets',
        url: 'https://github.com/acme-widgets',
      },
      fineGrained: false,
      extraScopes: [],
      readsPrivateRepositories: true,
      expiresAt: '2027-01-31T00:00:00.000Z',
    });
  });

  it('reports a token that never expires with no expiry', async () => {
    const acme = new AcmeWidgetsOrganization();
    acme.github.on({
      method: 'GET',
      path: '/user',
      reply: {
        body: { login: 'ada-example' },
        headers: { 'x-oauth-scopes': 'repo, read:org' },
      },
    });

    expect(await acme.inspect()).toMatchObject({ expiresAt: null });
  });

  it('only reads, whatever the token may write', async () => {
    const acme = new AcmeWidgetsOrganization();

    await acme.inspect();

    expect(acme.github.calls.every(({ method }) => method === 'GET')).toBe(
      true,
    );
  });

  it('sends the token only as the authorization of each call', async () => {
    const acme = new AcmeWidgetsOrganization();

    await acme.inspect();

    expect(
      new Set(acme.github.calls.map(({ authorization }) => authorization)),
    ).toEqual(new Set([`token ${token}`]));
  });
});

describe('GithubGuestTokenInspector reach', () => {
  it('reads the organization when more than 100 public repositories precede its private one', async () => {
    const publics = Array.from({ length: 120 }, (_, index) => ({
      full_name: `acme-widgets/public-${String(index)}`,
      private: false,
    }));
    const acme = new AcmeWidgetsOrganization({
      repositories: [...publics, { full_name: storefront, private: true }],
    });

    expect(await acme.inspect()).toMatchObject({
      readsPrivateRepositories: true,
    });
    expect(
      acme.github
        .callsTo({ method: 'GET', path: '/orgs/acme-widgets/repos' })
        .map(({ query }) => query.get('type')),
    ).toEqual(['private']);
  });

  it('does not read the organization when the token reaches only its public repositories', async () => {
    const acme = new AcmeWidgetsOrganization({
      repositories: [{ full_name: 'acme-widgets/website', private: false }],
    });

    expect(await acme.inspect()).toMatchObject({
      readsPrivateRepositories: false,
    });
  });

  it('reports a fine-grained token without reading its scopes or repositories', async () => {
    const acme = new AcmeWidgetsOrganization();
    acme.github.on({
      method: 'GET',
      path: '/user',
      reply: { body: { login: 'ada-example' } },
    });

    expect(await acme.inspect('github_pat_acme_widgets_fake')).toMatchObject({
      fineGrained: true,
      extraScopes: [],
      readsPrivateRepositories: false,
    });
    expect(
      acme.github.callsTo({ method: 'GET', path: '/orgs/acme-widgets/repos' }),
    ).toEqual([]);
  });
});

describe('GithubGuestTokenInspector scopes', () => {
  it('reports the scopes beyond repo and read:org', async () => {
    const acme = new AcmeWidgetsOrganization().withScopes(
      'gist, repo, workflow, read:org',
    );

    expect(await acme.inspect()).toMatchObject({
      extraScopes: ['gist', 'workflow'],
    });
  });

  it.each(['admin:org', 'write:org'])(
    'accepts %s as reading the organization, and reports it as extra',
    async (scope) => {
      const acme = new AcmeWidgetsOrganization().withScopes(`repo, ${scope}`);

      expect(await acme.inspect()).toMatchObject({ extraScopes: [scope] });
    },
  );

  it.each([
    ['repo', ['read:org']],
    ['read:org', ['repo']],
    ['gist', ['repo', 'read:org']],
    ['', ['repo', 'read:org']],
  ])('refuses a token with scopes "%s", naming %j', async (scopes, missing) => {
    const acme = new AcmeWidgetsOrganization().withScopes(scopes);

    const refusal = acme.inspect();

    await expect(refusal).rejects.toBeInstanceOf(GuestTokenScopesMissingError);
    await expect(refusal).rejects.toMatchObject({ missing });
  });
});

describe('GithubGuestTokenInspector single sign-on refusals', () => {
  it('refuses a token not authorized for the organization single sign-on, with the link GitHub gives', async () => {
    const acme = new AcmeWidgetsOrganization();
    acme.github.on({
      method: 'GET',
      path: '/orgs/acme-widgets/repos',
      reply: {
        status: 403,
        headers: {
          'x-github-sso':
            'required; url=https://github.com/orgs/acme-widgets/sso?authorization_request=fake',
        },
        body: {
          message: 'Resource protected by organization SAML enforcement.',
        },
      },
    });

    const refusal = acme.inspect();

    await expect(refusal).rejects.toBeInstanceOf(GuestTokenSsoRequiredError);
    await expect(refusal).rejects.toMatchObject({
      organization: 'acme-widgets',
      authorizeUrl:
        'https://github.com/orgs/acme-widgets/sso?authorization_request=fake',
    });
  });

  it('does not take a plain 403 for a single sign-on refusal', async () => {
    const acme = new AcmeWidgetsOrganization();
    acme.github.on({
      method: 'GET',
      path: '/orgs/acme-widgets/repos',
      reply: { status: 403, body: { message: 'Forbidden' } },
    });

    const refusal = acme.inspect();

    await expect(refusal).rejects.not.toBeInstanceOf(
      GuestTokenSsoRequiredError,
    );
    await expect(refusal).rejects.toBeInstanceOf(
      GuestTokenForbiddenByOrganizationError,
    );
    await expect(refusal).rejects.toMatchObject({
      organization: 'acme-widgets',
    });
  });
});

describe('GithubGuestTokenInspector single sign-on 404s', () => {
  it('refuses a 404 carrying the single sign-on header on the organization lookup, with the link GitHub gives', async () => {
    const acme = new AcmeWidgetsOrganization();
    acme.github.on({
      method: 'GET',
      path: '/orgs/acme-widgets',
      reply: {
        status: 404,
        headers: {
          'x-github-sso':
            'required; url=https://github.com/orgs/acme-widgets/sso?authorization_request=fake',
        },
        body: { message: 'Not Found' },
      },
    });

    const refusal = acme.inspect();

    await expect(refusal).rejects.toBeInstanceOf(GuestTokenSsoRequiredError);
    await expect(refusal).rejects.toMatchObject({
      organization: 'acme-widgets',
      authorizeUrl:
        'https://github.com/orgs/acme-widgets/sso?authorization_request=fake',
    });
  });

  it('refuses a 404 carrying the single sign-on header on the repository list', async () => {
    const acme = new AcmeWidgetsOrganization();
    acme.github.on({
      method: 'GET',
      path: '/orgs/acme-widgets/repos',
      reply: {
        status: 404,
        headers: { 'x-github-sso': 'required' },
        body: { message: 'Not Found' },
      },
    });

    const refusal = acme.inspect();

    await expect(refusal).rejects.toBeInstanceOf(GuestTokenSsoRequiredError);
    await expect(refusal).rejects.toMatchObject({ authorizeUrl: null });
  });
});

describe('GithubGuestTokenInspector single sign-on notices', () => {
  it('refuses a 200 repository list whose partial results name the organization', async () => {
    const acme = new AcmeWidgetsOrganization();
    acme.github.on({
      method: 'GET',
      path: '/orgs/acme-widgets/repos',
      reply: {
        headers: { 'x-github-sso': 'partial-results; organizations=1111,4242' },
        body: [],
      },
    });

    const refusal = acme.inspect();

    await expect(refusal).rejects.toBeInstanceOf(GuestTokenSsoRequiredError);
    await expect(refusal).rejects.toMatchObject({
      organization: 'acme-widgets',
    });
  });

  it('refuses a 200 repository list that requires single sign-on, with the link GitHub gives', async () => {
    const acme = new AcmeWidgetsOrganization();
    acme.github.on({
      method: 'GET',
      path: '/orgs/acme-widgets/repos',
      reply: {
        headers: {
          'x-github-sso':
            'required; url=https://github.com/orgs/acme-widgets/sso?authorization_request=fake',
        },
        body: [],
      },
    });

    await expect(acme.inspect()).rejects.toMatchObject({
      authorizeUrl:
        'https://github.com/orgs/acme-widgets/sso?authorization_request=fake',
    });
  });

  it('does not refuse partial results that name only other organizations', async () => {
    const acme = new AcmeWidgetsOrganization();
    acme.github.on({
      method: 'GET',
      path: '/orgs/acme-widgets/repos',
      reply: {
        headers: { 'x-github-sso': 'partial-results; organizations=1111,2222' },
        body: [{ full_name: storefront, private: true }],
      },
    });

    expect(await acme.inspect()).toMatchObject({
      readsPrivateRepositories: true,
    });
  });
});

describe('GithubGuestTokenInspector refusals', () => {
  it('rejects a token GitHub refuses', async () => {
    const acme = new AcmeWidgetsOrganization();
    acme.github.on({
      method: 'GET',
      path: '/user',
      reply: { status: 401, body: { message: 'Bad credentials' } },
    });

    await expect(acme.inspect()).rejects.toBeInstanceOf(
      GuestTokenRejectedError,
    );
  });

  it('names an organization the token cannot see', async () => {
    const acme = new AcmeWidgetsOrganization();

    await expect(
      acme.inspector.inspect({ organization: 'acme-gadgets', token }),
    ).rejects.toBeInstanceOf(GuestOrganizationNotFoundError);
  });

  it('says GitHub gave no usable answer on a server error', async () => {
    const acme = new AcmeWidgetsOrganization();
    acme.github.on({
      method: 'GET',
      path: '/user',
      reply: { status: 502, body: { message: 'Bad gateway' } },
    });

    await expect(acme.inspect()).rejects.toBeInstanceOf(
      GuestTokenUnavailableError,
    );
  });
});
