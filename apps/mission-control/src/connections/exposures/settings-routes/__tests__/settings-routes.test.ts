import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  adaId,
  ConnectionsHarness,
  graceId,
  graceWorkspaceId,
} from '#src/connections/__tests__/support/connections-harness.ts';
import {
  fakeGuestOrganization,
  fakeGuestToken,
} from '#src/connections/__tests__/support/github-guest/github-guest-support.ts';
import { launchProject } from '#src/connections/__tests__/support/github-project-follow-support.ts';
import { novaIdea } from '#src/connections/__tests__/support/jira-follow-support.ts';
import {
  fakeJiraEmail,
  fakeJiraSite,
  fakeJiraToken,
} from '#src/connections/__tests__/support/jira-site-support.ts';
import { fakeToken } from '#src/connections/__tests__/support/projects-token-support.ts';
import { TwoWorkspaces } from '#src/connections/__tests__/support/workspaces/two-workspaces.ts';
import {
  WorkspaceEntryCases,
  workspaceSettings,
} from '#src/connections/__tests__/support/workspaces/workspace-entry-cases.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const workspaces = new TwoWorkspaces();
const missingConnection =
  '/api/connections/00000000-0000-4000-8000-0000000000c0';
const tokenUrl = `${missingConnection}/projects-token`;
const followsUrl = `${missingConnection}/github-project-follows`;
const choicesUrl = `${missingConnection}/github-projects`;
const { guestsUrl, sitesUrl, missingId, siteBody, missingSiteFollowsUrl } =
  workspaceSettings;

beforeEach(() => {
  ConnectionsHarness.freezeClock();
});

afterEach(async () => {
  await workspaces.stopAll();
  vi.useRealTimers();
});

describe('the settings routes between workspaces', () => {
  it.each([
    tokenUrl,
    followsUrl,
    choicesUrl,
    guestsUrl,
    sitesUrl,
    missingSiteFollowsUrl,
    `${missingSiteFollowsUrl.replace('follows', 'follow-search')}?q=nova`,
  ])(
    'answers 401 signed out and 409 to a session naming a workspace the person has left at %s',
    async (url) => {
      const harness = await workspaces.harness();
      const app = await harness.start();

      const signedOut = await app.inject({ url });
      harness.leave({ userId: adaId, workspaceId: foundingWorkspaceId });
      const left = await app.inject({
        url,
        headers: ConnectionsHarness.cookie(adaId),
      });

      expect(signedOut.statusCode).toBe(401);
      expect(left.statusCode).toBe(409);
      expect(left.json()).toMatchObject({ code: 'NO_ACTIVE_WORKSPACE' });
    },
  );
});

describe('the settings routes’ writes without a workspace', () => {
  it.each([
    { method: 'PUT', url: tokenUrl, payload: { token: fakeToken } },
    { method: 'DELETE', url: tokenUrl },
    { method: 'POST', url: followsUrl, payload: launchProject },
    { method: 'DELETE', url: `${followsUrl}/PVT_launch` },
    {
      method: 'POST',
      url: '/api/github/guests',
      payload: { organization: fakeGuestOrganization, token: fakeGuestToken },
    },
    { method: 'POST', url: sitesUrl, payload: siteBody },
    { method: 'DELETE', url: `${guestsUrl}/${missingId}` },
    { method: 'DELETE', url: `${sitesUrl}/${missingId}` },
    { method: 'POST', url: missingSiteFollowsUrl, payload: novaIdea },
    { method: 'DELETE', url: `${missingSiteFollowsUrl}/NOVA-1` },
  ] as const)(
    'answers 401 signed out and 409 to a session naming a workspace the person has left at $method $url',
    async (write) => {
      const harness = await workspaces.harness();
      const app = await harness.start();

      const signedOut = await app.inject(write);
      harness.leave({ userId: adaId, workspaceId: foundingWorkspaceId });
      const left = await app.inject({
        ...write,
        headers: ConnectionsHarness.cookie(adaId),
      });

      expect([signedOut.statusCode, left.statusCode]).toEqual([401, 409]);
      expect(left.json()).toMatchObject({ code: 'NO_ACTIVE_WORKSPACE' });
    },
  );
});

describe('the settings routes over another workspace’s connection', () => {
  it('answers 404 to reads and writes', async () => {
    const harness = await workspaces.harness();
    const { id } = await TwoWorkspaces.connectInAdas(harness);
    const app = await harness.start();
    const headers = ConnectionsHarness.cookie(graceId);
    const base = `/api/connections/${id}`;

    const responses = await Promise.all([
      app.inject({ url: `${base}/projects-token`, headers }),
      app.inject({
        method: 'PUT',
        url: `${base}/projects-token`,
        headers,
        payload: { token: fakeToken },
      }),
      app.inject({ url: `${base}/github-project-follows`, headers }),
      app.inject({
        method: 'POST',
        url: `${base}/github-project-follows`,
        headers,
        payload: launchProject,
      }),
    ]);

    expect(responses.map(({ statusCode }) => statusCode)).toEqual(
      Array<number>(4).fill(404),
    );
    expect(harness.projectsTokenRows.rows.size).toBe(0);
    expect(harness.githubProjectFollowRows.rows.size).toBe(0);
  });
});

describe('POST guest tokens and Jira sites', () => {
  it('stores each in the owner’s active workspace', async () => {
    const harness = await workspaces.harness();
    harness.join({
      userId: adaId,
      workspaceId: graceWorkspaceId,
      role: 'owner',
    });
    const app = await harness.start();
    const headers = ConnectionsHarness.cookie(adaId, graceWorkspaceId);

    await app.inject({
      method: 'POST',
      url: '/api/github/guests',
      headers,
      payload: { organization: fakeGuestOrganization, token: fakeGuestToken },
    });
    await app.inject({
      method: 'POST',
      url: '/api/jira/sites',
      headers,
      payload: {
        site: fakeJiraSite,
        email: fakeJiraEmail,
        token: fakeJiraToken,
      },
    });

    expect(
      [...harness.githubGuestRows.rows.values()].map((row) => row.workspaceId),
    ).toEqual([graceWorkspaceId]);
    expect(
      [...harness.jiraSiteRows.rows.values()].map((row) => row.workspaceId),
    ).toEqual([graceWorkspaceId]);
  });
});

describe('the settings routes for a member', () => {
  it('refuses token and Project follow writes and adding a guest or a site, storing nothing', async () => {
    const { app, harness, connectionId, headers } =
      await workspaces.joinedByGrace();
    const base = `/api/connections/${connectionId}`;

    const responses = await Promise.all([
      app.inject({
        method: 'PUT',
        url: `${base}/projects-token`,
        headers,
        payload: { token: fakeToken },
      }),
      app.inject({
        method: 'DELETE',
        url: `${base}/projects-token`,
        headers,
      }),
      app.inject({
        method: 'POST',
        url: `${base}/github-project-follows`,
        headers,
        payload: launchProject,
      }),
      app.inject({
        method: 'DELETE',
        url: `${base}/github-project-follows/PVT_launch`,
        headers,
      }),
      app.inject({
        method: 'POST',
        url: '/api/github/guests',
        headers,
        payload: {
          organization: fakeGuestOrganization,
          token: fakeGuestToken,
        },
      }),
      app.inject({
        method: 'POST',
        url: '/api/jira/sites',
        headers,
        payload: {
          site: fakeJiraSite,
          email: fakeJiraEmail,
          token: fakeJiraToken,
        },
      }),
    ]);

    expect(responses.map(({ statusCode }) => statusCode)).toEqual(
      Array<number>(6).fill(403),
    );
    expect(harness.projectsTokenRows.rows.size).toBe(0);
    expect(harness.githubProjectFollowRows.rows.size).toBe(0);
    expect(harness.githubGuestRows.rows.size).toBe(0);
    expect(harness.jiraSiteRows.rows.size).toBe(0);
  });
});

describe('the settings routes’ reads for a member', () => {
  it('answers the workspace’s token status and followed Projects', async () => {
    const { app, connectionId, headers } = await workspaces.joinedByGrace();
    const base = `/api/connections/${connectionId}`;

    const token = await app.inject({ url: `${base}/projects-token`, headers });
    const follows = await app.inject({
      url: `${base}/github-project-follows`,
      headers,
    });

    expect([token.statusCode, follows.statusCode]).toEqual([200, 200]);
  });
});

WorkspaceEntryCases.define(workspaces);
