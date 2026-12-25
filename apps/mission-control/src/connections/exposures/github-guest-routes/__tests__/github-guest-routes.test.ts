import {
  GuestOrganizationNotFoundError,
  GuestTokenUnavailableError,
  TrackerRateLimitedError,
} from '@dash/integrations-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  adaId,
  ConnectionsHarness,
  graceId,
} from '#src/connections/__tests__/support/connections-harness.ts';
import type { ConnectListener } from '#src/connections/contracts/connect-listener.ts';
import {
  fakeGuestInspection,
  fakeGuestOrganization,
  fakeGuestToken,
} from '#src/connections/__tests__/support/github-guest/github-guest-support.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const running: ConnectionsHarness[] = [];
const guestsUrl = '/api/github/guests';

class Guests {
  static async started() {
    const harness = new ConnectionsHarness();
    running.push(harness);
    return { harness, app: await harness.start() };
  }

  static add(props: {
    app: Awaited<ReturnType<ConnectionsHarness['start']>>;
    userId?: string;
    payload?: Record<string, string>;
  }) {
    return props.app.inject({
      method: 'POST',
      url: guestsUrl,
      headers: ConnectionsHarness.cookie(props.userId ?? adaId),
      payload: {
        organization: fakeGuestOrganization,
        token: fakeGuestToken,
        ...props.payload,
      },
    });
  }
}

beforeEach(() => {
  ConnectionsHarness.freezeClock();
});

afterEach(async () => {
  vi.useRealTimers();
  await Promise.all(running.splice(0).map(async (harness) => harness.stop()));
});

describe('github guest routes', () => {
  it('need a signed-in person', async () => {
    const { app } = await Guests.started();

    const responses = await Promise.all([
      app.inject({ url: guestsUrl }),
      app.inject({
        method: 'POST',
        url: guestsUrl,
        payload: { organization: fakeGuestOrganization, token: fakeGuestToken },
      }),
      app.inject({
        method: 'DELETE',
        url: `${guestsUrl}/${crypto.randomUUID()}`,
      }),
    ]);

    expect(responses.map(({ statusCode }) => statusCode)).toEqual([
      401, 401, 401,
    ]);
  });

  it('add a checked token and show only the organization, the account, the last four characters and when it expires', async () => {
    const { app, harness } = await Guests.started();

    const added = await Guests.add({ app });
    const listed = await app.inject({
      url: guestsUrl,
      headers: ConnectionsHarness.cookie(adaId),
    });

    const guest = {
      id: expect.any(String),
      organization: 'acme-widgets',
      viewerLogin: 'ada-example',
      token: { set: true, lastFour: 'wxyz', fineGrained: false },
      reviewAccess: 'unknown',
      expiresAt: fakeGuestInspection.expiresAt,
      checkedAt: '2026-11-26T12:00:00.000Z',
      connectedAt: '2026-11-26T12:00:00.000Z',
    };
    expect(added.statusCode).toBe(201);
    expect(added.json()).toEqual({ ...guest, warning: null });
    expect(listed.json()).toEqual({ guests: [guest] });
    expect(added.body + listed.body).not.toContain(fakeGuestToken);
    expect(harness.guestTokenInspector.inspected).toEqual([
      { organization: fakeGuestOrganization, token: fakeGuestToken },
    ]);
  });
});

describe('github guest routes between workspaces', () => {
  it('show each workspace only its own guest connections', async () => {
    const { app } = await Guests.started();
    await Guests.add({ app });

    const response = await app.inject({
      url: guestsUrl,
      headers: ConnectionsHarness.cookie(graceId),
    });

    expect(response.json()).toEqual({ guests: [] });
  });

  it('tell the listeners the person has a new GitHub connection to read', async () => {
    const connected: Parameters<ConnectListener['connected']>[0][] = [];
    const harness = new ConnectionsHarness({
      listeners: [
        {
          connected: async (props) => {
            connected.push(props);
            await Promise.resolve();
          },
          reinstated: async () => {
            await Promise.resolve();
          },
        },
      ],
    });
    running.push(harness);

    await Guests.add({ app: await harness.start() });

    expect(connected).toEqual([
      { provider: 'github', userId: adaId, workspaceId: foundingWorkspaceId },
    ]);
  });
});

describe('github guest routes removing', () => {
  it('remove a guest connection and answer the ones left', async () => {
    const { app, harness } = await Guests.started();
    const { id } = (await Guests.add({ app })).json<{ id: string }>();

    const removed = await app.inject({
      method: 'DELETE',
      url: `${guestsUrl}/${id}`,
      headers: ConnectionsHarness.cookie(adaId),
    });

    expect(removed.statusCode).toBe(200);
    expect(removed.json()).toEqual({ guests: [] });
    expect(harness.githubGuestRows.rows.size).toBe(0);
  });

  it('answer 404 to another workspace removing it, and leave it in place', async () => {
    const { app, harness } = await Guests.started();
    const { id } = (await Guests.add({ app })).json<{ id: string }>();

    const refused = await app.inject({
      method: 'DELETE',
      url: `${guestsUrl}/${id}`,
      headers: ConnectionsHarness.cookie(graceId),
    });

    expect(refused.statusCode).toBe(404);
    expect(refused.json()).toMatchObject({ code: 'GITHUB_GUEST_NOT_FOUND' });
    expect(harness.githubGuestRows.rows.size).toBe(1);
  });
});

describe('github guest routes token refusals', () => {
  it('answer 422 for a fine-grained token, saying Dash needs a classic token', async () => {
    const { app, harness } = await Guests.started();
    harness.guestTokenInspector.inspections.set('github_pat_fine_synthetic', {
      ...fakeGuestInspection,
      fineGrained: true,
      readsPrivateRepositories: false,
    });

    const refused = await Guests.add({
      app,
      payload: { token: 'github_pat_fine_synthetic' },
    });

    expect(refused.statusCode).toBe(422);
    expect(refused.json()).toMatchObject({
      message: expect.stringContaining('needs a classic personal access token'),
    });
    expect(refused.json<{ message: string }>().message).toContain(
      'check results',
    );
    expect(harness.githubGuestRows.rows.size).toBe(0);
  });
});

describe('github guest routes warnings', () => {
  it('keep a token with extra scopes and warn, naming them', async () => {
    const { app, harness } = await Guests.started();
    harness.guestTokenInspector.inspections.set('ghp_broad_synthetic_abcd', {
      ...fakeGuestInspection,
      extraScopes: ['workflow', 'gist'],
    });

    const added = await Guests.add({
      app,
      payload: { token: 'ghp_broad_synthetic_abcd' },
    });

    expect(added.statusCode).toBe(201);
    expect(added.json()).toMatchObject({
      warning: expect.stringContaining('workflow, gist'),
    });
    expect(added.body).not.toContain('ghp_broad_synthetic_abcd');
    expect(harness.githubGuestRows.rows.size).toBe(1);
  });

  it('answer 422 for a token GitHub rejects and for an organization it does not show', async () => {
    const { app, harness } = await Guests.started();
    harness.guestTokenInspector.failures.set(
      'github_pat_missing_synthetic',
      new GuestOrganizationNotFoundError({
        provider: 'github',
        organization: fakeGuestOrganization,
      }),
    );

    const refused = await Promise.all([
      Guests.add({ app, payload: { token: 'github_pat_unknown_synthetic' } }),
      Guests.add({ app, payload: { token: 'github_pat_missing_synthetic' } }),
    ]);

    expect(refused.map(({ statusCode }) => statusCode)).toEqual([422, 422]);
    expect(refused[0]?.json()).toMatchObject({
      message: expect.stringContaining('rejected that token'),
    });
    expect(refused[1]?.json()).toMatchObject({
      message: expect.stringContaining('no organization named'),
    });
  });

  it('answer 502 when GitHub gives no usable answer, and keep nothing', async () => {
    const { app, harness } = await Guests.started();
    harness.guestTokenInspector.failures.set(
      fakeGuestToken,
      new GuestTokenUnavailableError({ provider: 'github' }),
    );

    const failed = await Guests.add({ app });

    expect(failed.statusCode).toBe(502);
    expect(failed.json()).toMatchObject({ code: 'GITHUB_GUEST_UNAVAILABLE' });
    expect(harness.githubGuestRows.rows.size).toBe(0);
  });
});

describe('github guest routes rate limits', () => {
  it('answer 502 naming when to retry when GitHub rate limits the check, and keep nothing', async () => {
    const { app, harness } = await Guests.started();
    harness.guestTokenInspector.failures.set(
      fakeGuestToken,
      new TrackerRateLimitedError({
        provider: 'github',
        resetAt: new Date('2026-12-01T10:45:00.000Z'),
      }),
    );

    const failed = await Guests.add({ app });

    expect(failed.statusCode).toBe(502);
    expect(failed.json()).toMatchObject({
      code: 'GITHUB_GUEST_UNAVAILABLE',
      message: expect.stringContaining('try again after 10:45 UTC'),
    });
    expect(harness.githubGuestRows.rows.size).toBe(0);
  });
});

describe('github guest routes other refusals', () => {
  it('answer 422 for an organization added again', async () => {
    const { app, harness } = await Guests.started();
    await Guests.add({ app });

    const again = await Guests.add({ app });

    expect(again.statusCode).toBe(422);
    expect(again.json()).toMatchObject({
      message: expect.stringContaining('already connected'),
    });
    expect(harness.githubGuestRows.rows.size).toBe(1);
  });

  it('refuse a body that is not an organization name and a bare token', async () => {
    const { app, harness } = await Guests.started();

    const responses = await Promise.all([
      Guests.add({ app, payload: { organization: 'not an org!' } }),
      Guests.add({ app, payload: { token: 'has spaces in it' } }),
      Guests.add({ app, payload: { organization: '' } }),
    ]);

    expect(responses.map(({ statusCode }) => statusCode)).toEqual([
      400, 400, 400,
    ]);
    expect(harness.guestTokenInspector.inspected).toEqual([]);
  });

  it('limit how often one person may add or remove guest connections, then let the next window through', async () => {
    const { app } = await Guests.started();
    const attempt = async () =>
      Guests.add({ app, payload: { token: 'github_pat_unknown_synthetic' } });

    const statuses: number[] = [];
    for (let count = 0; count < 11; count += 1) {
      statuses.push((await attempt()).statusCode);
    }
    vi.setSystemTime(Date.now() + 15 * 60 * 1000);

    expect(statuses).toEqual([...Array<number>(10).fill(422), 429]);
    expect((await attempt()).statusCode).toBe(422);
  });
});
