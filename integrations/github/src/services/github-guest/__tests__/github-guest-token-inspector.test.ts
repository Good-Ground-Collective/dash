import {
  GuestOrganizationNotFoundError,
  GuestTokenRejectedError,
  GuestTokenUnavailableError,
} from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import {
  FakeGuestGithub,
  type GuestReply,
} from '#src/__tests__/support/fake-guest-github.ts';
import { GithubGuestTokenInspector } from '#src/services/github-guest/github-guest-token-inspector.ts';

const token = 'github_pat_acme_widgets_fake';
const storefront = 'acme-widgets/storefront';

const userReply: GuestReply = {
  body: { login: 'ada-example' },
  headers: {
    'github-authentication-token-expiration': '2027-01-31 00:00:00 UTC',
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

  inspect(candidate = token) {
    return this.inspector.inspect({
      organization: 'acme-widgets',
      token: candidate,
    });
  }
}

describe('GithubGuestTokenInspector what the token may do', () => {
  it('reports a read-only token owned by the organization, with who it acts as and when it expires', async () => {
    const acme = new AcmeWidgets();

    expect(await acme.inspect()).toEqual({
      viewerLogin: 'ada-example',
      organization: {
        externalId: '4242',
        login: 'acme-widgets',
        url: 'https://github.com/acme-widgets',
      },
      fineGrained: true,
      ownedByOrganization: true,
      expiresAt: '2027-01-31T00:00:00.000Z',
    });
  });

  it('reports a token that never expires with no expiry', async () => {
    const acme = new AcmeWidgets();
    acme.github.on({
      method: 'GET',
      path: '/user',
      reply: { body: { login: 'ada-example' } },
    });

    expect(await acme.inspect()).toMatchObject({ expiresAt: null });
  });

  it('reports a token the same whatever it may write, since Dash only reads', async () => {
    const acme = new AcmeWidgets();

    expect(await acme.inspect()).not.toHaveProperty('canWrite');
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

describe('GithubGuestTokenInspector ownership', () => {
  it('owns the organization when more than 100 public repositories precede its private one', async () => {
    const publics = Array.from({ length: 120 }, (_, index) => ({
      full_name: `acme-widgets/public-${String(index)}`,
      private: false,
    }));
    const acme = new AcmeWidgets({
      repositories: [...publics, { full_name: storefront, private: true }],
    });

    expect(await acme.inspect()).toMatchObject({ ownedByOrganization: true });
    expect(
      acme.github
        .callsTo({ method: 'GET', path: '/orgs/acme-widgets/repos' })
        .map(({ query }) => query.get('type')),
    ).toEqual(['private']);
  });

  it('does not own the organization when the token reaches only its public repositories', async () => {
    const acme = new AcmeWidgets({
      repositories: [{ full_name: 'acme-widgets/website', private: false }],
    });

    expect(await acme.inspect()).toMatchObject({
      ownedByOrganization: false,
    });
  });

  it('reports a classic token as not fine-grained without reading its repositories', async () => {
    const acme = new AcmeWidgets();

    expect(await acme.inspect('ghp_classic_fake')).toMatchObject({
      fineGrained: false,
      ownedByOrganization: false,
    });
    expect(acme.github.calls.some(({ method }) => method === 'POST')).toBe(
      false,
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
