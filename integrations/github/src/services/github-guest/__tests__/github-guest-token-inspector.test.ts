import {
  GuestOrganizationNotFoundError,
  GuestTokenRejectedError,
  GuestTokenUnavailableError,
} from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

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

interface ProbeAnswers {
  issues: GuestReply;
  contents: GuestReply;
}

/** What the issues and pulls probes, and the contents probe, answer for a token that may write, may not, or may write only Contents. */
class ProbeReplies {
  static of(props: {
    writes?: boolean;
    writeStatus?: number;
    contentsOnly?: boolean;
  }): ProbeAnswers {
    const readOnly: GuestReply = {
      status: props.writeStatus ?? 403,
      body: { message: 'Resource not accessible by personal access token' },
    };
    const validation: GuestReply = {
      status: 422,
      body: { message: 'Validation Failed' },
    };
    if (props.contentsOnly) {
      return { issues: readOnly, contents: validation };
    }
    const reply = props.writes ? validation : readOnly;
    return { issues: reply, contents: reply };
  }
}

/** An organization `acme-widgets` with one public and one private repository, whose private one lets a token write only when `writes` says so. */
class AcmeWidgets {
  readonly github = new FakeGuestGithub();
  readonly inspector = new GithubGuestTokenInspector({
    request: this.github.request,
  });

  constructor(
    props: {
      repositories?: { full_name: string; private: boolean }[];
      writes?: boolean;
      writeStatus?: number;
      contentsOnly?: boolean;
    } = {},
  ) {
    const repositories = props.repositories ?? [
      { full_name: 'acme-widgets/website', private: false },
      { full_name: storefront, private: true },
    ];
    const replies = ProbeReplies.of(props);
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
      })
      .on({
        method: 'POST',
        path: `/repos/${storefront}/issues`,
        reply: replies.issues,
      })
      .on({
        method: 'POST',
        path: `/repos/${storefront}/pulls`,
        reply: replies.issues,
      })
      .on({
        method: 'POST',
        path: `/repos/${storefront}/git/refs`,
        reply: replies.contents,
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
      canWrite: false,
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

  it('reports a token that may write, told by validation failing instead of permission', async () => {
    const acme = new AcmeWidgets({ writes: true });

    expect(await acme.inspect()).toMatchObject({ canWrite: true });
  });
});

describe('GithubGuestTokenInspector contents probe', () => {
  it('reports a token whose only write is Contents as able to write', async () => {
    const acme = new AcmeWidgets({ contentsOnly: true });

    expect(await acme.inspect()).toMatchObject({ canWrite: true });
  });

  it('reports a read-only token as unable to write after probing contents too', async () => {
    const acme = new AcmeWidgets();

    expect(await acme.inspect()).toMatchObject({ canWrite: false });
    expect(
      acme.github.callsTo({
        method: 'POST',
        path: `/repos/${storefront}/git/refs`,
      }),
    ).toHaveLength(1);
  });

  it('probes with no ref and no sha, so the fake records that no ref was created', async () => {
    const acme = new AcmeWidgets({ contentsOnly: true });
    const created: string[] = [];
    acme.github.on({
      method: 'POST',
      path: `/repos/${storefront}/git/refs`,
      reply: (call) => {
        const sent = z
          .object({ ref: z.string().min(1), sha: z.string().min(1) })
          .safeParse(JSON.parse(call.body ?? '{}'));
        if (sent.success) {
          created.push(sent.data.ref);
        }
        return { status: 422, body: { message: 'Validation Failed' } };
      },
    });

    await acme.inspect();

    expect(
      acme.github.callsTo({
        method: 'POST',
        path: `/repos/${storefront}/git/refs`,
      }),
    ).toHaveLength(1);
    expect(created).toEqual([]);
  });

  it('says a permission cannot be told when no repository answers the contents probe', async () => {
    const acme = new AcmeWidgets({ contentsOnly: true });
    acme.github.on({
      method: 'POST',
      path: `/repos/${storefront}/git/refs`,
      reply: { status: 404, body: { message: 'Not Found' } },
    });

    await expect(acme.inspect()).rejects.toBeInstanceOf(
      GuestTokenUnavailableError,
    );
  });
});

describe('GithubGuestTokenInspector probes', () => {
  it('probes with a body that has no title, so no probe can create anything', async () => {
    const acme = new AcmeWidgets({ writes: true });

    await acme.inspect();

    const probes = acme.github.calls.filter(({ method }) => method === 'POST');
    expect(probes.length).toBeGreaterThan(0);
    for (const probe of probes) {
      expect(JSON.parse(probe.body ?? '{}')).toEqual({ body: '' });
    }
  });

  it('probes issues and pull requests, and stops at the first that may write', async () => {
    const acme = new AcmeWidgets({ writes: true });

    await acme.inspect();

    expect(
      acme.github.callsTo({
        method: 'POST',
        path: `/repos/${storefront}/issues`,
      }),
    ).toHaveLength(1);
    expect(
      acme.github.callsTo({
        method: 'POST',
        path: `/repos/${storefront}/pulls`,
      }),
    ).toHaveLength(0);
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
      canWrite: false,
    });
  });

  it('reports a classic token as not fine-grained without probing anything', async () => {
    const acme = new AcmeWidgets();

    expect(await acme.inspect('ghp_classic_fake')).toMatchObject({
      fineGrained: false,
      ownedByOrganization: false,
    });
    expect(acme.github.calls.some(({ method }) => method === 'POST')).toBe(
      false,
    );
  });

  it('says a permission cannot be told when no repository answers its probe', async () => {
    const acme = new AcmeWidgets({ writeStatus: 404 });

    await expect(acme.inspect()).rejects.toBeInstanceOf(
      GuestTokenUnavailableError,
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
