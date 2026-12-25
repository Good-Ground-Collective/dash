import {
  InstallationNotFoundError,
  TrackerRateLimitedError,
} from '@dash/integrations-core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  appConfig,
  FakeGithub,
  installationUrl,
} from '#src/__tests__/support/fake-github.ts';

afterEach(() => {
  vi.useRealTimers();
});

describe('GithubInstallationPermissions read', () => {
  it('says the App may write pull requests when the installation grants write', async () => {
    const github = new FakeGithub().withInstallation();

    await expect(
      github.permissionsReader().read({ installationId: '42' }),
    ).resolves.toEqual({
      pullRequests: 'write',
      issues: 'none',
      organizationProjects: 'none',
    });
  });

  it('reads the installation with an App JWT and nothing else', async () => {
    const github = new FakeGithub().withInstallation();

    await github.permissionsReader().read({ installationId: '42' });

    expect(github.calls).toHaveLength(1);
    expect(FakeGithub.jwtIssuer(github.calls[0]?.authorization)).toBe(
      appConfig.appId,
    );
  });

  it('says the App may only read pull requests when the installation grants read', async () => {
    const github = new FakeGithub().withInstallationPermissions({
      pull_requests: 'read',
    });

    await expect(
      github.permissionsReader().read({ installationId: '42' }),
    ).resolves.toMatchObject({ pullRequests: 'read' });
  });

  it('counts admin as write', async () => {
    const github = new FakeGithub().withInstallationPermissions({
      pull_requests: 'admin',
    });

    await expect(
      github.permissionsReader().read({ installationId: '42' }),
    ).resolves.toMatchObject({ pullRequests: 'write' });
  });

  it('ignores permissions it does not use, whatever their level', async () => {
    const github = new FakeGithub().withInstallationPermissions({
      metadata: 'read',
      some_new_permission: 'manage',
      pull_requests: 'write',
    });

    await expect(
      github.permissionsReader().read({ installationId: '42' }),
    ).resolves.toEqual({
      pullRequests: 'write',
      issues: 'none',
      organizationProjects: 'none',
    });
  });

  it('says none when the installation has no pull request permission', async () => {
    const github = new FakeGithub().withInstallationPermissions({
      metadata: 'read',
    });

    await expect(
      github.permissionsReader().read({ installationId: '42' }),
    ).resolves.toMatchObject({ pullRequests: 'none' });
  });
});

describe('GithubInstallationPermissions read issues and Projects', () => {
  it.each([
    ['read', 'read'],
    ['write', 'write'],
    ['admin', 'write'],
  ])(
    'reads %s issues and organization Projects as %s',
    async (granted, level) => {
      const github = new FakeGithub().withInstallationPermissions({
        issues: granted,
        organization_projects: granted,
      });

      await expect(
        github.permissionsReader().read({ installationId: '42' }),
      ).resolves.toEqual({
        pullRequests: 'none',
        issues: level,
        organizationProjects: level,
      });
    },
  );
});

describe('GithubInstallationPermissions read failures', () => {
  it('rejects with installation not found when GitHub has no such installation', async () => {
    await expect(
      new FakeGithub().permissionsReader().read({ installationId: '42' }),
    ).rejects.toThrow(InstallationNotFoundError);
  });

  it('rejects with a rate limit when GitHub is limiting the App', async () => {
    const github = new FakeGithub().on({
      method: 'GET',
      url: installationUrl,
      reply: () => ({
        status: 429,
        headers: { 'retry-after': '30' },
        body: { message: 'Too Many Requests' },
      }),
    });

    await expect(
      github.permissionsReader().read({ installationId: '42' }),
    ).rejects.toThrow(TrackerRateLimitedError);
  });

  it('leaves other failures as they are', async () => {
    const github = new FakeGithub().on({
      method: 'GET',
      url: installationUrl,
      reply: () => ({ status: 500, body: { message: 'Server Error' } }),
    });

    const read = github.permissionsReader().read({ installationId: '42' });

    await expect(read).rejects.toMatchObject({ status: 500 });
    await expect(read).rejects.not.toBeInstanceOf(TrackerRateLimitedError);
  });
});
