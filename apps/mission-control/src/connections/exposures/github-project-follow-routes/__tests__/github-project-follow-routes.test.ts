import { maxFollowedProjects } from '@dash/integrations-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  adaId,
  ConnectionsHarness,
  graceId,
} from '#src/connections/__tests__/support/connections-harness.ts';
import { FollowRequests } from '#src/connections/__tests__/support/github-project-follow-requests.ts';
import {
  archiveProject,
  launchProject,
} from '#src/connections/__tests__/support/github-project-follow-support.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const running: ConnectionsHarness[] = [];

beforeEach(() => {
  ConnectionsHarness.freezeClock();
});

afterEach(async () => {
  vi.useRealTimers();
  await Promise.all(running.splice(0).map(async (harness) => harness.stop()));
});

describe('github project follow routes', () => {
  it('need a signed-in person', async () => {
    const { app, organisationId } = await FollowRequests.started(running);

    const responses = await Promise.all([
      app.inject({ url: FollowRequests.follows(organisationId) }),
      app.inject({ url: FollowRequests.available(organisationId) }),
      app.inject({
        method: 'POST',
        url: FollowRequests.follows(organisationId),
        payload: launchProject,
      }),
      app.inject({
        method: 'DELETE',
        url: `${FollowRequests.follows(organisationId)}/PVT_launch`,
      }),
    ]);

    expect(responses.map(({ statusCode }) => statusCode)).toEqual([
      401, 401, 401, 401,
    ]);
  });

  it('list nothing followed before a choice is made', async () => {
    const { app, organisationId } = await FollowRequests.started(running);

    const response = await FollowRequests.list({
      app,
      connectionId: organisationId,
    });

    expect(response.json()).toEqual({ follows: [] });
  });
});

describe('github project follow routes choices', () => {
  it('are for those who manage connections, while every member reads what is followed', async () => {
    const { app, harness, organisationId } =
      await FollowRequests.started(running);
    const connectionId = organisationId;
    harness.join({
      userId: graceId,
      workspaceId: foundingWorkspaceId,
      role: 'member',
    });
    const headers = ConnectionsHarness.cookie(graceId, foundingWorkspaceId);

    const choices = await app.inject({
      url: FollowRequests.available(connectionId),
      headers,
    });
    const followed = await app.inject({
      url: FollowRequests.follows(connectionId),
      headers,
    });

    expect(choices.statusCode).toBe(403);
    expect(choices.json()).toMatchObject({
      code: 'WORKSPACE_PERMISSION_DENIED',
    });
    expect(followed.statusCode).toBe(200);
  });
});

describe('github project follow routes following', () => {
  it('follow and unfollow, answering what is followed afterwards, and keep the choice for the next read', async () => {
    const { app, organisationId } = await FollowRequests.started(running);
    const connectionId = organisationId;

    const first = await FollowRequests.follow({ app, connectionId });
    const second = await FollowRequests.follow({
      app,
      connectionId,
      payload: archiveProject,
    });
    const listed = await FollowRequests.list({ app, connectionId });
    const removed = await FollowRequests.unfollow({
      app,
      connectionId,
      projectId: 'PVT_launch',
    });

    expect(first.statusCode).toBe(201);
    expect(first.json()).toEqual({ follows: [launchProject] });
    expect(second.json()).toEqual({
      follows: [launchProject, archiveProject],
    });
    expect(listed.json()).toEqual({ follows: [launchProject, archiveProject] });
    expect(removed.statusCode).toBe(200);
    expect(removed.json()).toEqual({ follows: [archiveProject] });
  });

  it('follow a Project once and keep its latest title', async () => {
    const { app, organisationId } = await FollowRequests.started(running);
    const connectionId = organisationId;

    await FollowRequests.follow({ app, connectionId });
    const renamed = await FollowRequests.follow({
      app,
      connectionId,
      payload: { ...launchProject, title: 'Launch 2027' },
    });

    expect(renamed.json()).toEqual({
      follows: [{ ...launchProject, title: 'Launch 2027' }],
    });
  });

  it('refuse a Project that is not a valid follow', async () => {
    const { app, organisationId } = await FollowRequests.started(running);

    const response = await FollowRequests.follow({
      app,
      connectionId: organisationId,
      payload: { id: 'PVT_launch' },
    });

    expect(response.statusCode).toBe(400);
  });
});

describe('github project follow routes limits and listeners', () => {
  it('refuse a follow past the most one connection may hold, but still refresh a Project already followed', async () => {
    const { app, organisationId } = await FollowRequests.started(running);
    const connectionId = organisationId;
    for (let number = 1; number <= maxFollowedProjects; number += 1) {
      await FollowRequests.follow({
        app,
        connectionId,
        payload: { ...launchProject, id: `PVT_${number}`, number },
      });
    }

    const refused = await FollowRequests.follow({ app, connectionId });
    const refreshed = await FollowRequests.follow({
      app,
      connectionId,
      payload: { ...launchProject, id: 'PVT_1', number: 1, title: 'Renamed' },
    });

    expect(refused.statusCode).toBe(422);
    expect(refused.json()).toMatchObject({
      code: 'GITHUB_PROJECT_FOLLOW_LIMIT',
    });
    expect(refreshed.statusCode).toBe(201);
  });

  it('ask for a read of the connection after each change, and a listener that fails never fails the change', async () => {
    const { app, harness, organisationId } =
      await FollowRequests.started(running);
    const connectionId = organisationId;
    harness.projectFollowListener.failing = true;

    const followed = await FollowRequests.follow({ app, connectionId });
    const unfollowed = await FollowRequests.unfollow({
      app,
      connectionId,
      projectId: 'PVT_launch',
    });

    expect([followed.statusCode, unfollowed.statusCode]).toEqual([201, 200]);
    expect(harness.projectFollowListener.changed).toEqual([
      connectionId,
      connectionId,
    ]);
  });
});

describe('github project follow routes for another person’s connection', () => {
  it('leave it alone and say it does not exist', async () => {
    const { app, harness, organisationId } =
      await FollowRequests.started(running);
    const connectionId = organisationId;
    await FollowRequests.follow({ app, connectionId });

    const responses = await Promise.all([
      FollowRequests.list({ app, connectionId, userId: graceId }),
      FollowRequests.choices({ app, connectionId, userId: graceId }),
      FollowRequests.follow({
        app,
        connectionId,
        userId: graceId,
        payload: archiveProject,
      }),
      FollowRequests.unfollow({
        app,
        connectionId,
        projectId: 'PVT_launch',
        userId: graceId,
      }),
      FollowRequests.list({
        app,
        connectionId: '00000000-0000-4000-8000-0000000000ff',
        userId: adaId,
      }),
    ]);

    expect(responses.map(({ statusCode }) => statusCode)).toEqual([
      404, 404, 404, 404, 404,
    ]);
    expect(harness.followableProjects.listed).toEqual([]);
    expect(harness.projectFollowListener.changed).toEqual([connectionId]);
    expect((await FollowRequests.list({ app, connectionId })).json()).toEqual({
      follows: [launchProject],
    });
  });
});
