import { generateKeyPairSync } from 'node:crypto';

import { vi } from 'vitest';

/** A GitHub App and a stand-in for GitHub's answers about its installation. */
export class GithubGrantStub {
  static readonly INSTALLATION = {
    id: 42,
    account: {
      id: 9919,
      login: 'acme',
      type: 'Organization',
      html_url: 'https://github.com/acme',
      avatar_url: 'https://avatars.githubusercontent.com/u/9919?v=4',
    },
    repository_selection: 'selected',
    html_url: 'https://github.com/organizations/acme/settings/installations/42',
    suspended_at: null,
    permissions: {
      contents: 'admin',
      pull_requests: 'write',
      issues: 'write',
      organization_projects: 'admin',
    },
  };

  static readonly REPOSITORIES = ['app', 'site'].map((name, index) => ({
    id: index + 1,
    full_name: `acme/${name}`,
    html_url: `https://github.com/acme/${name}`,
    default_branch: 'main',
    archived: false,
    pushed_at: '2026-11-20T00:00:00Z',
  }));

  static readonly APP = {
    appId: '1234',
    slug: 'acme-agent',
    installationId: '42',
    privateKey: GithubGrantStub.privateKey(),
  };
  static readonly REQUESTED: string[] = [];

  static privateKey(): string {
    return generateKeyPairSync('rsa', {
      modulusLength: 2048,
      privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
      publicKeyEncoding: { type: 'spki', format: 'pem' },
    }).privateKey;
  }

  /**
   * Answers the installation read with `read`, the repository list with `list` when given, and
   * everything else as GitHub would.
   */
  static answering(
    read: { status?: number; body: object },
    list?: { status: number; body: object },
  ): void {
    vi.stubGlobal('fetch', async (url: string) => {
      const { pathname } = new URL(url);
      GithubGrantStub.REQUESTED.push(pathname);
      if (/^\/app\/installations\/\d+$/.test(pathname)) {
        return Response.json(read.body, { status: read.status ?? 200 });
      }
      if (pathname !== '/installation/repositories') {
        return Response.json({
          token: 'ghs_minted',
          expires_at: '2030-01-01T01:00:00Z',
        });
      }
      return list === undefined
        ? Response.json({
            total_count: GithubGrantStub.REPOSITORIES.length,
            repositories: GithubGrantStub.REPOSITORIES,
          })
        : Response.json(list.body, { status: list.status });
    });
  }

  static tokensMinted(): string[] {
    return GithubGrantStub.REQUESTED.filter((path) =>
      path.endsWith('/access_tokens'),
    );
  }

  static reset(): void {
    GithubGrantStub.REQUESTED.length = 0;
    vi.unstubAllGlobals();
  }
}
