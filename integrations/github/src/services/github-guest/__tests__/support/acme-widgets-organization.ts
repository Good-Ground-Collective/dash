import {
  FakeGuestGithub,
  type GuestReply,
} from '#src/__tests__/support/fake-guest-github.ts';
import { storefront } from '#src/services/github-guest/__tests__/support/guest-github-payloads.ts';
import { GithubGuestTokenInspector } from '#src/services/github-guest/github-guest-token-inspector.ts';

export const token = 'ghp_acme_widgets_fake';

const userReply: GuestReply = {
  body: { login: 'ada-example' },
  headers: {
    'github-authentication-token-expiration': '2027-01-31 00:00:00 UTC',
    'x-oauth-scopes': 'repo, read:org',
  },
};

/** An organization `acme-widgets` with one public and one private repository. */
export class AcmeWidgetsOrganization {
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
