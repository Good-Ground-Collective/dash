import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  adaId,
  ConnectionsHarness,
  graceId,
} from '#src/connections/__tests__/support/connections-harness.ts';
import {
  adaInstallation,
  fakeToken,
  readOnlyInspection,
} from '#src/connections/__tests__/support/projects-token-support.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const running: ConnectionsHarness[] = [];

class Tokens {
  /** A harness where Ada made a connection for her personal account. */
  static async started() {
    const harness = new ConnectionsHarness();
    running.push(harness);
    const personal = await harness.connections.saveOwned({
      provider: 'github',
      workspaceId: foundingWorkspaceId,
      connectedBy: adaId,
      installation: adaInstallation,
    });
    return {
      harness,
      app: await harness.start(),
      personalId: personal.id,
    };
  }

  static url(connectionId: string): string {
    return `/api/connections/${connectionId}/projects-token`;
  }
}

beforeEach(() => {
  ConnectionsHarness.freezeClock();
});

afterEach(async () => {
  vi.useRealTimers();
  await Promise.all(running.splice(0).map((harness) => harness.stop()));
});

describe('projects token routes', () => {
  it('need a signed-in person', async () => {
    const { app, personalId } = await Tokens.started();

    const response = await app.inject({ url: Tokens.url(personalId) });

    expect(response.statusCode).toBe(401);
  });

  it('answer not set before a token is saved', async () => {
    const { app, personalId } = await Tokens.started();

    const response = await app.inject({
      url: Tokens.url(personalId),
      headers: ConnectionsHarness.cookie(adaId),
    });

    expect(response.json()).toEqual({ set: false, lastFour: null, scopes: [] });
  });

  it('save a checked token and answer only whether it is set, its last four characters and its scopes', async () => {
    const { app, personalId, harness } = await Tokens.started();
    const asAda = ConnectionsHarness.cookie(adaId);

    const saved = await app.inject({
      method: 'PUT',
      url: Tokens.url(personalId),
      headers: asAda,
      payload: { token: fakeToken },
    });
    const read = await app.inject({
      url: Tokens.url(personalId),
      headers: asAda,
    });

    expect(saved.json()).toEqual({
      set: true,
      lastFour: '6789',
      scopes: ['read:project'],
      warning: null,
    });
    expect(read.json()).toEqual({
      set: true,
      lastFour: '6789',
      scopes: ['read:project'],
    });
    expect(saved.body + read.body).not.toContain(fakeToken);
    expect(harness.projectsTokenInspector.inspected).toEqual([fakeToken]);
  });
});

describe('projects token routes refusals and warnings', () => {
  it('carry the warning for a token that can do more than Dash needs', async () => {
    const { app, personalId, harness } = await Tokens.started();
    harness.projectsTokenInspector.inspections.set(fakeToken, {
      ...readOnlyInspection,
      scopes: ['repo', 'read:project'],
      broaderScopes: ['repo'],
    });

    const saved = await app.inject({
      method: 'PUT',
      url: Tokens.url(personalId),
      headers: ConnectionsHarness.cookie(adaId),
      payload: { token: fakeToken },
    });

    expect(saved.statusCode).toBe(200);
    expect(saved.json()).toMatchObject({
      warning: expect.stringContaining('read:project'),
    });
  });

  it('answer 422 with a message to show for a token that is refused, without the token', async () => {
    const { app, personalId, harness } = await Tokens.started();
    harness.projectsTokenInspector.inspections.clear();

    const refused = await app.inject({
      method: 'PUT',
      url: Tokens.url(personalId),
      headers: ConnectionsHarness.cookie(adaId),
      payload: { token: fakeToken },
    });

    expect(refused.statusCode).toBe(422);
    expect(refused.json()).toMatchObject({
      code: 'PROJECTS_TOKEN_REFUSED',
      message: expect.stringContaining('rejected that token'),
    });
    expect(refused.body).not.toContain(fakeToken);
    expect(harness.projectsTokenRows.rows.size).toBe(0);
  });

  it('refuse a body that is not a bare token', async () => {
    const { app, personalId } = await Tokens.started();

    const response = await app.inject({
      method: 'PUT',
      url: Tokens.url(personalId),
      headers: ConnectionsHarness.cookie(adaId),
      payload: { token: 'not a token' },
    });

    expect(response.statusCode).toBe(400);
  });
});

describe('projects token routes for someone else’s connection', () => {
  it('answer 404 to another person, for reading, saving and removing alike', async () => {
    const { app, personalId, harness } = await Tokens.started();
    const asGrace = ConnectionsHarness.cookie(graceId);

    const responses = await Promise.all([
      app.inject({ url: Tokens.url(personalId), headers: asGrace }),
      app.inject({
        method: 'PUT',
        url: Tokens.url(personalId),
        headers: asGrace,
        payload: { token: fakeToken },
      }),
      app.inject({
        method: 'DELETE',
        url: Tokens.url(personalId),
        headers: asGrace,
      }),
    ]);

    expect(responses.map(({ statusCode }) => statusCode)).toEqual([
      404, 404, 404,
    ]);
    expect(harness.projectsTokenInspector.inspected).toEqual([]);
    expect(harness.projectsTokenRows.rows.size).toBe(0);
  });

  it('answer 404 for a connection that does not exist', async () => {
    const { app } = await Tokens.started();

    const response = await app.inject({
      url: Tokens.url(crypto.randomUUID()),
      headers: ConnectionsHarness.cookie(adaId),
    });

    expect(response.statusCode).toBe(404);
  });

  it('leave the owner’s token in place when another person tries to remove it', async () => {
    const { app, personalId, harness } = await Tokens.started();
    await app.inject({
      method: 'PUT',
      url: Tokens.url(personalId),
      headers: ConnectionsHarness.cookie(adaId),
      payload: { token: fakeToken },
    });

    await app.inject({
      method: 'DELETE',
      url: Tokens.url(personalId),
      headers: ConnectionsHarness.cookie(graceId),
    });

    expect(
      await harness.projectsTokenVault.open({ connectionId: personalId }),
    ).toBe(fakeToken);
  });
});

describe('projects token routes rate limit', () => {
  it('limit how often one person may save or remove tokens, then let the next window through', async () => {
    const { app, personalId } = await Tokens.started();
    const asAda = ConnectionsHarness.cookie(adaId);
    const attempt = async () =>
      app.inject({
        method: 'PUT',
        url: Tokens.url(personalId),
        headers: asAda,
        payload: { token: 'ghp_unknownToken0123456789' },
      });

    const statuses: number[] = [];
    for (let count = 0; count < 11; count += 1) {
      statuses.push((await attempt()).statusCode);
    }
    const removed = await app.inject({
      method: 'DELETE',
      url: Tokens.url(personalId),
      headers: asAda,
    });
    vi.setSystemTime(Date.now() + 15 * 60 * 1000);

    expect(statuses).toEqual([...Array<number>(10).fill(422), 429]);
    expect(removed.statusCode).toBe(429);
    expect((await attempt()).statusCode).toBe(422);
  });
});
