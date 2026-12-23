import { describe, expect, it } from 'vitest';

import {
  agentApp,
  agentInstallation,
  appRoute,
  FakeGithubApp,
  grantedPermissions,
  installationRoute,
  tokenRoute,
} from '#src/services/github-app-token-minter/__tests__/support/fake-github-app.ts';

describe('GithubAppTokenMinter verify', () => {
  it('accepts a matching App and installation, read with an App JWT', async () => {
    const github = new FakeGithubApp();

    expect(await github.minter().verify({ installationId: '42' })).toEqual({
      ok: true,
      appSlug: 'acme-agent',
      botLogin: 'acme-agent[bot]',
    });
    expect(github.calls.map((call) => call.route)).toEqual([
      appRoute,
      installationRoute,
    ]);
    expect(github.firstJwtClaims()).toContain('"iss":"1234"');
    expect(github.calls[1]?.authorization).toContain(github.firstJwt());
  });

  it.each([
    ['GitHub refuses the JWT', { status: 401, body: { message: 'Bad' } }],
    ['the key belongs to another App id', { body: { ...agentApp, id: 9 } }],
    [
      'the key belongs to another slug',
      { body: { ...agentApp, slug: 'other' } },
    ],
  ])('reports key_mismatch when %s', async (_, reply) => {
    const github = new FakeGithubApp({ replies: { [appRoute]: reply } });

    expect(await github.minter().verify({ installationId: '42' })).toEqual({
      ok: false,
      reason: 'key_mismatch',
    });
  });

  it.each([
    ['GitHub has none', { status: 404, body: { message: 'Not Found' } }],
    ['it is another App’s', { body: { ...agentInstallation, app_id: 9 } }],
  ])('reports installation_not_found when %s', async (_, reply) => {
    const github = new FakeGithubApp({
      replies: { [installationRoute]: reply },
    });

    expect(await github.minter().verify({ installationId: '42' })).toEqual({
      ok: false,
      reason: 'installation_not_found',
    });
  });

  it('reports a suspended installation', async () => {
    const github = new FakeGithubApp({
      replies: {
        [installationRoute]: {
          body: { ...agentInstallation, suspended_at: '2029-01-01T00:00:00Z' },
        },
      },
    });

    expect(await github.minter().verify({ installationId: '42' })).toEqual({
      ok: false,
      reason: 'suspended',
    });
  });
});

describe('GithubAppTokenMinter verify permissions', () => {
  it('lists permissions that are absent or too low', async () => {
    const { workflows: _, ...rest } = grantedPermissions;
    const github = new FakeGithubApp({
      replies: {
        [installationRoute]: {
          body: {
            ...agentInstallation,
            permissions: { ...rest, contents: 'read' },
          },
        },
      },
    });

    expect(await github.minter().verify({ installationId: '42' })).toEqual({
      ok: false,
      reason: 'missing_permissions',
      missing: [
        { permission: 'contents', access: 'write' },
        { permission: 'workflows', access: 'write' },
      ],
    });
  });

  it('accepts a higher level than the one required', async () => {
    const github = new FakeGithubApp({
      replies: {
        [installationRoute]: {
          body: {
            ...agentInstallation,
            permissions: {
              ...grantedPermissions,
              organization_projects: 'admin',
              members: 'write',
            },
          },
        },
      },
    });

    expect(
      await github.minter().verify({ installationId: '42' }),
    ).toMatchObject({ ok: true });
  });
});

describe('GithubAppTokenMinter mint', () => {
  it('returns the installation token with its expiry, and reuses it', async () => {
    const github = new FakeGithubApp();
    const minter = github.minter();

    const first = await minter.mint({ installationId: '42' });
    const second = await minter.mint({ installationId: '42' });

    expect(first).toEqual({
      token: 'ghs_minted',
      expiresAt: '2030-01-01T01:00:00Z',
    });
    expect(second).toEqual(first);
    expect(github.calls.map((call) => call.route)).toEqual([tokenRoute]);
  });
});

describe('GithubAppTokenMinter errors', () => {
  it('rejects a failed verify without the key or the JWT', async () => {
    const github = new FakeGithubApp({
      replies: {
        [installationRoute]: { status: 500, body: { message: 'Server Error' } },
      },
    });

    const reported = await FakeGithubApp.rejectionOf(
      github.minter().verify({ installationId: '42' }),
    );

    expect(reported).toContain('Server Error');
    expect(reported).not.toContain(github.firstJwt());
    expect(reported).not.toContain('PRIVATE KEY');
  });

  it('rejects a refused mint without the key or the JWT', async () => {
    const github = new FakeGithubApp({
      replies: {
        [tokenRoute]: { status: 403, body: { message: 'Refused' } },
      },
    });

    const reported = await FakeGithubApp.rejectionOf(
      github.minter().mint({ installationId: '42' }),
    );

    expect(reported).toContain('Refused');
    expect(reported).not.toContain(github.firstJwt());
    expect(reported).not.toContain('PRIVATE KEY');
  });

  it('rejects a mint for a suspended installation with GitHub’s status and words', async () => {
    const github = new FakeGithubApp({
      replies: {
        [tokenRoute]: {
          status: 403,
          body: { message: 'This installation has been suspended' },
        },
      },
    });

    await expect(
      github.minter().mint({ installationId: '42' }),
    ).rejects.toMatchObject({
      status: 403,
      message: expect.stringContaining('installation has been suspended'),
    });
  });
});
