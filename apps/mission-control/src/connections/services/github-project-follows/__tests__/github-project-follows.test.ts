import {
  ProjectsTokenRejectedError,
  TrackerRateLimitedError,
} from '@dash/integrations-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ConnectionsHarness } from '#src/connections/__tests__/support/connections-harness.ts';
import { FollowRequests } from '#src/connections/__tests__/support/github-project-follow-requests.ts';
import {
  archiveProject,
  launchProject,
} from '#src/connections/__tests__/support/github-project-follow-support.ts';
import { fakeToken } from '#src/connections/__tests__/support/projects-token-support.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const running: ConnectionsHarness[] = [];

beforeEach(() => {
  ConnectionsHarness.freezeClock();
});

afterEach(async () => {
  vi.useRealTimers();
  await Promise.all(running.splice(0).map(async (harness) => harness.stop()));
});

describe('OwnedGithubProjectFollows listing the Projects of an organisation', () => {
  it('use its installation and page back to older Projects', async () => {
    const { app, harness, organisationId } =
      await FollowRequests.started(running);
    const connectionId = organisationId;

    const first = await FollowRequests.choices({ app, connectionId });
    const second = await FollowRequests.choices({
      app,
      connectionId,
      after: '1',
    });

    expect(first.json()).toEqual({
      projects: [launchProject],
      nextCursor: '1',
    });
    expect(second.json()).toEqual({
      projects: [archiveProject],
      nextCursor: null,
    });
    expect(harness.followableProjects.listed).toEqual([
      expect.objectContaining({
        installationId: '42',
        account: expect.objectContaining({ login: 'acme' }),
      }),
      expect.objectContaining({ installationId: '42', after: '1' }),
    ]);
  });

  it('say when GitHub’s budget for the connection is spent', async () => {
    const { app, harness, organisationId } =
      await FollowRequests.started(running);
    harness.followableProjects.failure = new TrackerRateLimitedError({
      provider: 'github',
      resetAt: new Date('2026-11-26T13:00:00Z'),
    });

    const response = await FollowRequests.choices({
      app,
      connectionId: organisationId,
    });

    expect(response.statusCode).toBe(429);
    expect(response.json()).toMatchObject({
      code: 'GITHUB_PROJECTS_RATE_LIMITED',
    });
  });
});

describe('OwnedGithubProjectFollows listing the Projects of a personal account', () => {
  it('use its owner’s token, which stays out of the answer', async () => {
    const { app, harness, personalId } = await FollowRequests.started(running);
    await harness.projectsTokenVault.hold({
      workspaceId: foundingWorkspaceId,
      connectionId: personalId,
      token: fakeToken,
      scopes: ['read:project'],
    });

    const response = await FollowRequests.choices({
      app,
      connectionId: personalId,
    });

    expect(response.statusCode).toBe(200);
    expect(response.body).not.toContain(fakeToken);
    expect(harness.followableProjects.listed[0]).toMatchObject({
      account: { login: 'ada', kind: 'user' },
      projectsToken: fakeToken,
    });
  });

  it('need a Projects token before any Projects are listed', async () => {
    const { app, harness, personalId } = await FollowRequests.started(running);

    const response = await FollowRequests.choices({
      app,
      connectionId: personalId,
    });

    expect(response.statusCode).toBe(422);
    expect(response.json()).toMatchObject({
      code: 'GITHUB_PROJECTS_UNREADABLE',
    });
    expect(harness.followableProjects.listed).toEqual([]);
  });

  it('say so when GitHub rejects the stored Projects token', async () => {
    const { app, harness, personalId } = await FollowRequests.started(running);
    await harness.projectsTokenVault.hold({
      workspaceId: foundingWorkspaceId,
      connectionId: personalId,
      token: fakeToken,
      scopes: ['read:project'],
    });
    harness.followableProjects.failure = new ProjectsTokenRejectedError({
      provider: 'github',
    });

    const response = await FollowRequests.choices({
      app,
      connectionId: personalId,
    });

    expect(response.statusCode).toBe(422);
    expect(response.json()).toMatchObject({
      code: 'GITHUB_PROJECTS_UNREADABLE',
    });
  });
});
