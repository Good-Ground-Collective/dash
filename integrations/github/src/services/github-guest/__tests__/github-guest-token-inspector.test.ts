import {
  GuestOrganizationNotFoundError,
  GuestTokenRejectedError,
  GuestTokenScopesMissingError,
  GuestTokenSsoRequiredError,
  GuestTokenUnavailableError,
} from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import {
  FakeGuestGithub,
  type GuestReply,
} from '#src/__tests__/support/fake-guest-github.ts';
import { GithubGuestTokenInspector } from '#src/services/github-guest/github-guest-token-inspector.ts';

const token = 'ghp_acme_widgets_fake';
const storefront = 'acme-widgets/storefront';

const userReply: GuestReply = {
  body: { login: 'ada-example' },
  headers: {
    'github-authentication-token-expiration': '2027-01-31 00:00:00 UTC',
    'x-oauth-scopes': 'repo, read:org',
  },
};

/** An organization `acme-widgets` with one public and one private repository. */
class AcmeWidgets {
  readonly github = new FakeGuestGithub();
  readonly inspector = new GithubGuestTokenInspector({
    transport: this.github.transport,
  });

  constructor(
    props: {
      repositories?: { full_name: string; private: boolean }[];
    } = {},
  ) {
    const repositories = props.repositories ?? [
      { full_name: 'acme-widgets/website', private: false },
      { full_name: storefront, private: true },
    ];
    this.github
      .on({ method: 'GET', path: '/user', reply: userReply })
      .on({
        method: 'GET',
        path: '/orgs/acme-widgets',
        reply: {
          body: {
            id: 4242,
            login: 'acme-widgets',
            html_url: 'https://github.com/acme-widgets',
          },
        },
      })
      .on({
        method: 'GET',
        path: '/orgs/acme-widgets/repos',
        reply: (call) => ({
          body:
            call.query.get('type') === 'private'
              ? repositories.filter(({ private: hidden }) => hidden)
              : repositories,
        }),
      });
  }

  withScopes(scopes: string): this {
    this.github.on({
      method: 'GET',
      path: '/user',
      reply: {
        ...userReply,
        headers: { ...userReply.headers, 'x-oauth-scopes': scopes },
      },
    });
    return this;
  }

  inspect(candidate = token) {
    return this.inspector.inspect({
      organization: 'acme-widgets',
      token: candidate,
    });
  }
}

describe('GithubGuestTokenInspector what the token may do', () => {
  it('reports a classic token with repo and read:org that reaches the organization, with who it acts as and when it expires', async () => {
    const acme = new AcmeWidgets();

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
    const acme = new AcmeWidgets();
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
    const acme = new AcmeWidgets();

    await acme.inspect();

    expect(acme.github.calls.every(({ method }) => method === 'GET')).toBe(
      true,
    );
  });

  it('sends the token only as the authorization of each call', async () => {
    const acme = new AcmeWidgets();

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
    const acme = new AcmeWidgets({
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
    const acme = new AcmeWidgets({
      repositories: [{ full_name: 'acme-widgets/website', private: false }],
    });

    expect(await acme.inspect()).toMatchObject({
      readsPrivateRepositories: false,
    });
  });

  it('reports a fine-grained token without reading its scopes or repositories', async () => {
    const acme = new AcmeWidgets();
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
    const acme = new AcmeWidgets().withScopes('gist, repo, workflow, read:org');

    expect(await acme.inspect()).toMatchObject({
      extraScopes: ['gist', 'workflow'],
    });
  });

  it('accepts admin:org as reading the organization, and reports it as extra', async () => {
    const acme = new AcmeWidgets().withScopes('repo, admin:org');

    expect(await acme.inspect()).toMatchObject({ extraScopes: ['admin:org'] });
  });

  it.each([
    ['repo', ['read:org']],
    ['read:org', ['repo']],
    ['gist', ['repo', 'read:org']],
    ['', ['repo', 'read:org']],
  ])('refuses a token with scopes "%s", naming %j', async (scopes, missing) => {
    const acme = new AcmeWidgets().withScopes(scopes);

    const refusal = acme.inspect();

    await expect(refusal).rejects.toBeInstanceOf(GuestTokenScopesMissingError);
    await expect(refusal).rejects.toMatchObject({ missing });
  });

  it('refuses a token not authorized for the organization single sign-on, with the link GitHub gives', async () => {
    const acme = new AcmeWidgets();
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
    const acme = new AcmeWidgets();
    acme.github.on({
      method: 'GET',
      path: '/orgs/acme-widgets/repos',
      reply: { status: 403, body: { message: 'Forbidden' } },
    });

    await expect(acme.inspect()).rejects.not.toBeInstanceOf(
      GuestTokenSsoRequiredError,
    );
  });
});

describe('GithubGuestTokenInspector refusals', () => {
  it('rejects a token GitHub refuses', async () => {
    const acme = new AcmeWidgets();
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
    const acme = new AcmeWidgets();

    await expect(
      acme.inspector.inspect({ organization: 'acme-gadgets', token }),
    ).rejects.toBeInstanceOf(GuestOrganizationNotFoundError);
  });

  it('says GitHub gave no usable answer on a server error', async () => {
    const acme = new AcmeWidgets();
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
