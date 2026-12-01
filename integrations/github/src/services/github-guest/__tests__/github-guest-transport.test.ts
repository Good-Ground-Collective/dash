import { describe, expect, it } from 'vitest';

import { FakeGuestGithub } from '#src/__tests__/support/fake-guest-github.ts';
import { AcmeWidgetsGithub } from '#src/services/github-guest/__tests__/support/acme-widgets-github.ts';
import { GithubGuestTokenInspector } from '#src/services/github-guest/github-guest-token-inspector.ts';
import type { GithubGuestRoute } from '#src/services/github-guest/github-guest-transport.ts';

describe('GithubGuestTransport', () => {
  it('sends a read as a GET', async () => {
    const github = new FakeGuestGithub().on({
      method: 'GET',
      path: '/user',
      reply: { body: { login: 'ada-example' } },
    });

    await github.transport.get({ route: 'GET /user', headers: {} });

    expect(github.calls.map(({ method }) => method)).toEqual(['GET']);
  });

  it('refuses any other method before anything is sent', async () => {
    const github = new FakeGuestGithub();
    const writes = [
      'POST /repos/{owner}/{repo}/issues',
      'PATCH /repos/{owner}/{repo}/issues/{issue_number}',
      'PUT /repos/{owner}/{repo}/pulls/{pull_number}/merge',
      'DELETE /repos/{owner}/{repo}/git/refs/{ref}',
    ];

    for (const route of writes) {
      await expect(
        github.transport.get({
          // SAFETY: the test hands the transport a route its type forbids, to prove it refuses it at run time too.
          route: route as GithubGuestRoute,
          headers: {},
        }),
      ).rejects.toThrow();
    }
    expect(github.calls).toEqual([]);
  });

  it('sends a GET even when the parameters name another method', async () => {
    const github = new FakeGuestGithub().on({
      method: 'GET',
      path: '/user',
      reply: { body: { login: 'ada-example' } },
    });

    await github.transport.get({
      route: 'GET /user',
      parameters: { method: 'POST' },
      headers: {},
    });

    expect(github.calls.map(({ method }) => method)).toEqual(['GET']);
  });

  it.each(['url', 'baseUrl'])(
    'refuses a %s parameter before anything is sent',
    async (key) => {
      const github = new FakeGuestGithub();

      await expect(
        github.transport.get({
          route: 'GET /user',
          parameters: { [key]: 'https://evil.example/elsewhere' },
          headers: {},
        }),
      ).rejects.toThrow();

      expect(github.calls).toEqual([]);
    },
  );
});

describe('guest GitHub traffic', () => {
  it('sends nothing but GET while a token is checked', async () => {
    const github = new FakeGuestGithub()
      .on({
        method: 'GET',
        path: '/user',
        reply: { body: { login: 'ada-example' } },
      })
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
        reply: {
          body: [{ full_name: 'acme-widgets/storefront', private: true }],
        },
      });

    await new GithubGuestTokenInspector({
      transport: github.transport,
    }).inspect({
      organization: 'acme-widgets',
      token: 'github_pat_acme_widgets_fake',
    });

    expect(github.calls.length).toBeGreaterThan(0);
    expect(github.calls.every(({ method }) => method === 'GET')).toBe(true);
  });

  it('sends nothing but GET while the activity is read', async () => {
    const acme = new AcmeWidgetsGithub();

    await acme.read();

    expect(acme.github.calls.length).toBeGreaterThan(0);
    expect(acme.github.calls.every(({ method }) => method === 'GET')).toBe(
      true,
    );
  });
});
