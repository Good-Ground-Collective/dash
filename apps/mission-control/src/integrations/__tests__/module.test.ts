import { generateKeyPairSync } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import {
  connectFlowCapability,
  siteCredentialCapability,
  sourceControlCapability,
  taskTrackerCapability,
} from '@dash/integrations-core';
import { ESLint } from 'eslint';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { IntegrationsModule } from '#src/integrations/module.ts';

const packageRoot = fileURLToPath(new URL('../../..', import.meta.url));
const eslint = new ESLint({ cwd: packageRoot });

class ImportBoundary {
  static async violations(props: {
    file: string;
    source: string;
  }): Promise<string[]> {
    const [result] = await eslint.lintText(props.source, {
      filePath: `${packageRoot}${props.file}`,
    });
    return (result?.messages ?? [])
      .filter(
        (message) =>
          message.ruleId === 'no-restricted-imports' ||
          message.ruleId === 'no-restricted-syntax',
      )
      .map((message) => message.message);
  }
}

const serviceFile = 'src/health/services/health-check/health-check.ts';
const providerImport =
  "import { GithubIntegration } from '@dash/integrations-github';\n\nexport const integration = new GithubIntegration({ id: 'github' });\n";

describe('IntegrationsModule', () => {
  it('registers GitHub for source control', () => {
    const { registry } = new IntegrationsModule({ githubApp: null });
    const ids = (offers: readonly { integration: { id: string } }[]) =>
      offers.map(({ integration }) => integration.id);
    expect(ids(registry.offering(sourceControlCapability))).toEqual(['github']);
  });

  it('registers Jira to check the credentials of a site', () => {
    const { registry } = new IntegrationsModule({ githubApp: null });

    expect(
      registry
        .offering(siteCredentialCapability)
        .map(({ integration }) => integration.provider),
    ).toEqual(['jira']);
  });

  it('offers no connect flow or task tracking until the GitHub App is configured', () => {
    const { registry } = new IntegrationsModule({ githubApp: null });

    expect(registry.offering(connectFlowCapability)).toEqual([]);
    expect(registry.offering(taskTrackerCapability)).toEqual([]);
  });
});

describe('IntegrationsModule agent GitHub Apps', () => {
  const app = {
    appId: '1234',
    slug: 'acme-agent',
    installationId: '42',
    privateKey: generateKeyPairSync('rsa', {
      modulusLength: 2048,
      privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
      publicKeyEncoding: { type: 'spki', format: 'pem' },
    }).privateKey,
  };
  const replies = new Map<string, unknown>(
    Object.entries({
      '/app': { id: 1234, slug: 'acme-agent' },
      '/app/installations/42': {
        app_id: 1234,
        suspended_at: null,
        permissions: {},
      },
      '/app/installations/42/access_tokens': {
        token: 'ghs_minted',
        expires_at: '2030-01-01T01:00:00Z',
        permissions: {},
      },
    }),
  );
  const agents: (string | null)[] = [];

  const stubGithub = () =>
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      agents.push(new Headers(init.headers).get('user-agent'));
      return Response.json(replies.get(new URL(url).pathname));
    });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reports what an installation lacks, asking as Mission Control', async () => {
    stubGithub();
    const { githubAppMinting } = new IntegrationsModule({ githubApp: null });

    const check = await githubAppMinting.verify(app);

    expect(check).toMatchObject({ ok: false, reason: 'missing_permissions' });
    expect(check.ok ? [] : check.missing).toContainEqual({
      permission: 'contents',
      access: 'write',
    });
    expect(agents.at(-1)).toContain('dash-mission-control');
  });

  it('mints a token for the App’s installation', async () => {
    stubGithub();
    const { githubAppMinting } = new IntegrationsModule({ githubApp: null });

    await expect(githubAppMinting.minterFor(app).mint()).resolves.toEqual({
      token: 'ghs_minted',
      expiresAt: '2030-01-01T01:00:00Z',
    });
  });
});

const installation = {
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
  permissions: { contents: 'admin', pull_requests: 'write' },
};
const repositories = ['app', 'site'].map((name, index) => ({
  id: index + 1,
  full_name: `acme/${name}`,
  html_url: `https://github.com/acme/${name}`,
  default_branch: 'main',
  archived: false,
  pushed_at: '2026-11-20T00:00:00Z',
}));

/** A GitHub App and a stand-in for GitHub's answers about its installation. */
class GithubGrantStub {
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
   * Answers the installation read with `read`, and the token and repository list as GitHub would.
   */
  static answering(read: { status?: number; body: object }): void {
    vi.stubGlobal('fetch', async (url: string) => {
      const { pathname } = new URL(url);
      GithubGrantStub.REQUESTED.push(pathname);
      if (/^\/app\/installations\/\d+$/.test(pathname)) {
        return Response.json(read.body, { status: read.status ?? 200 });
      }
      return Response.json(
        pathname === '/installation/repositories'
          ? { total_count: repositories.length, repositories }
          : { token: 'ghs_minted', expires_at: '2030-01-01T01:00:00Z' },
      );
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

describe('IntegrationsModule agent GitHub App grants', () => {
  const { APP: app, REQUESTED: requested } = GithubGrantStub;
  const grantOf = () =>
    new IntegrationsModule({ githubApp: null }).githubAppMinting.grantOf(app);

  afterEach(() => {
    GithubGrantStub.reset();
  });

  it('counts admin as write and lists the installation’s repositories', async () => {
    GithubGrantStub.answering({ body: installation });

    await expect(grantOf()).resolves.toEqual({
      suspended: false,
      permissions: { contents: 'write', pullRequests: 'write' },
      repositories: ['acme/app', 'acme/site'],
    });
  });

  it('gives null for a permission the installation does not have', async () => {
    GithubGrantStub.answering({
      body: { ...installation, permissions: { contents: 'write' } },
    });

    await expect(grantOf()).resolves.toMatchObject({
      permissions: { contents: 'write', pullRequests: null },
    });
  });

  it('lists no repositories for a suspended installation', async () => {
    GithubGrantStub.answering({
      body: { ...installation, suspended_at: '2026-11-20T00:00:00Z' },
    });

    await expect(grantOf()).resolves.toMatchObject({
      suspended: true,
      repositories: [],
    });
    expect(requested).toEqual(['/app/installations/42']);
  });

  it('finds no grant when the installation is gone', async () => {
    GithubGrantStub.answering({ status: 404, body: { message: 'Not Found' } });

    await expect(grantOf()).resolves.toBeNull();
    expect(requested).toEqual(['/app/installations/42']);
  });
});

describe('IntegrationsModule agent GitHub App installation tokens', () => {
  const { APP: app, REQUESTED: requested } = GithubGrantStub;

  afterEach(() => {
    GithubGrantStub.reset();
  });

  it('reuses the installation token while the credentials stay the same', async () => {
    GithubGrantStub.answering({ body: installation });
    const { githubAppMinting } = new IntegrationsModule({ githubApp: null });

    await githubAppMinting.grantOf(app);
    await githubAppMinting.grantOf(app);

    expect(GithubGrantStub.tokensMinted()).toHaveLength(1);
    expect(
      requested.filter((path) => path === '/app/installations/42'),
    ).toHaveLength(2);
  });

  it.each([
    { appId: '5678' },
    { installationId: '43' },
    {
      privateKey: GithubGrantStub.privateKey(),
    },
  ])('mints again when the %o changes', async (change) => {
    GithubGrantStub.answering({ body: installation });
    const { githubAppMinting } = new IntegrationsModule({ githubApp: null });

    await githubAppMinting.grantOf(app);
    await githubAppMinting.grantOf({ ...app, ...change });

    expect(GithubGrantStub.tokensMinted()).toHaveLength(2);
  });
});

describe('provider import boundary', () => {
  it('fails a service that imports a provider package', async () => {
    await expect(
      ImportBoundary.violations({ file: serviceFile, source: providerImport }),
    ).resolves.toEqual([
      expect.stringContaining('Depend on @dash/integrations-core'),
    ]);
  });

  it('fails a type-only provider import', async () => {
    await expect(
      ImportBoundary.violations({
        file: serviceFile,
        source:
          "import type { GithubIntegration } from '@dash/integrations-github';\n\nexport type Wired = GithubIntegration;\n",
      }),
    ).resolves.toEqual([
      expect.stringContaining('Depend on @dash/integrations-core'),
    ]);
  });

  it('fails a dynamic provider import', async () => {
    await expect(
      ImportBoundary.violations({
        file: serviceFile,
        source:
          "export const load = () => import('@dash/integrations-github');\n",
      }),
    ).resolves.toEqual([
      expect.stringContaining('Depend on @dash/integrations-core'),
    ]);
  });

  it('allows a dynamic import of the core package', async () => {
    await expect(
      ImportBoundary.violations({
        file: serviceFile,
        source:
          "export const load = () => import('@dash/integrations-core');\n",
      }),
    ).resolves.toEqual([]);
  });

  it('allows a service to import the core package', async () => {
    await expect(
      ImportBoundary.violations({
        file: serviceFile,
        source:
          "import { taskTrackerCapability } from '@dash/integrations-core';\n\nexport const capability = taskTrackerCapability;\n",
      }),
    ).resolves.toEqual([]);
  });

  it('allows the wiring module to import a provider package', async () => {
    await expect(
      ImportBoundary.violations({
        file: 'src/integrations/module.ts',
        source: providerImport,
      }),
    ).resolves.toEqual([]);
  });
});
