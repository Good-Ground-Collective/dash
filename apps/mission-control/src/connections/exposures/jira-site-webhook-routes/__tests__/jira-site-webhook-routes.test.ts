import {
  JiraAdminRequiredError,
  SiteCredentialsRejectedError,
  SiteUnavailableError,
} from '@dash/integrations-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  adaId,
  ConnectionsHarness,
  graceId,
} from '#src/connections/__tests__/support/connections-harness.ts';
import {
  fakeJiraSite,
  fakeJiraToken,
} from '#src/connections/__tests__/support/jira-site-support.ts';
import { JiraSiteWebhookScene } from '#src/connections/__tests__/support/jira-webhooks/jira-site-webhook-scene.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const where = { provider: 'jira', site: fakeJiraSite };
const scenes: JiraSiteWebhookScene[] = [];

class Scenes {
  static async started(): Promise<JiraSiteWebhookScene> {
    const scene = await JiraSiteWebhookScene.started();
    scenes.push(scene);
    return scene;
  }
}

beforeEach(() => {
  ConnectionsHarness.freezeClock();
});

afterEach(async () => {
  vi.useRealTimers();
  await Promise.all(scenes.splice(0).map(async (scene) => scene.stop()));
});

describe('jira site webhook state', () => {
  it('is not registered before anyone registers it', async () => {
    const scene = await Scenes.started();

    const state = await scene.state();

    expect(state.statusCode).toBe(200);
    expect(state.json()).toEqual({ registered: false });
  });

  it('gives the last delivery once registered', async () => {
    const scene = await Scenes.started();
    await scene.register();
    const { row } = await scene.stored();

    const before = await scene.state();
    await scene.harness.jiraWebhookVault.markDelivered({
      hookId: row?.hookId ?? '',
      at: new Date(),
      event: 'jira:issue_updated',
    });
    const after = await scene.state();

    expect(before.json()).toEqual({
      registered: true,
      lastDeliveryAt: null,
      lastDeliveryEvent: null,
    });
    expect(after.json()).toEqual({
      registered: true,
      lastDeliveryAt: '2026-11-26T12:00:00.000Z',
      lastDeliveryEvent: 'jira:issue_updated',
    });
  });
});

describe('registering a jira site webhook', () => {
  it('registers a new 32-byte secret and the callback with the person’s own token', async () => {
    const scene = await Scenes.started();

    const registered = await scene.register();
    const { row, secret } = await scene.stored();

    expect(registered.statusCode).toBe(201);
    expect(registered.json()).toMatchObject({ registered: true });
    expect(Buffer.from(secret ?? '', 'base64url')).toHaveLength(32);
    expect(scene.harness.webhookAdministration.changes).toEqual([
      {
        method: 'register',
        token: fakeJiraToken,
        webhookId: '1',
        url: scene.callbackUrl(row?.hookId),
        secret,
      },
    ]);
    expect(row).toMatchObject({
      site: fakeJiraSite,
      jiraWebhookId: '1',
      registeredBy: scene.siteId,
      registeredAt: '2026-11-26T12:00:00.000Z',
    });
    expect(registered.body).not.toContain(secret);
  });

  it('replaces the registered webhook in place when registered again', async () => {
    const scene = await Scenes.started();
    await scene.register();
    const first = await scene.stored();

    await scene.register();
    const second = await scene.stored();

    expect(second.row?.hookId).toBe(first.row?.hookId);
    expect(second.secret).not.toBe(first.secret);
    expect(
      scene.harness.webhookAdministration.changes.map(({ method }) => method),
    ).toEqual(['register', 'rotate']);
    expect(scene.harness.webhookAdministration.held.size).toBe(1);
  });

  it('registers afresh when Jira no longer has the webhook', async () => {
    const scene = await Scenes.started();
    await scene.register();
    scene.harness.webhookAdministration.held.clear();

    const again = await scene.register();
    const { row, secret } = await scene.stored();

    expect(again.statusCode).toBe(201);
    expect(row?.jiraWebhookId).toBe('2');
    expect(scene.harness.webhookAdministration.held.get('2')?.secret).toBe(
      secret,
    );
  });
});

describe('rotating a jira site webhook', () => {
  it('sends a new secret to the same webhook, then stores it with the time', async () => {
    const scene = await Scenes.started();
    await scene.register();
    const first = await scene.stored();
    vi.setSystemTime(new Date('2026-11-27T12:00:00Z'));

    const rotated = await scene.rotate();
    const second = await scene.stored();

    expect(rotated.statusCode).toBe(200);
    expect(second.secret).not.toBe(first.secret);
    expect(second.row?.rotatedAt).toBe('2026-11-27T12:00:00.000Z');
    expect(scene.harness.webhookAdministration.changes.at(-1)).toMatchObject({
      method: 'rotate',
      webhookId: '1',
      secret: second.secret,
    });
    expect(rotated.body).not.toContain(second.secret);
  });

  it('answers 409 when no webhook is registered', async () => {
    const scene = await Scenes.started();

    const refused = await scene.rotate();

    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({
      code: 'JIRA_WEBHOOK_NOT_REGISTERED',
    });
    expect(scene.harness.webhookAdministration.changes).toEqual([]);
  });
});

describe('jira site webhook refusals by Atlassian', () => {
  it('answer 403 JIRA_ADMIN_REQUIRED and stay not registered for a non-admin', async () => {
    const scene = await Scenes.started();
    scene.harness.webhookAdministration.failure = new JiraAdminRequiredError(
      where,
    );

    const refused = await scene.register();

    expect(refused.statusCode).toBe(403);
    expect(refused.json()).toMatchObject({ code: 'JIRA_ADMIN_REQUIRED' });
    expect(refused.body).not.toContain(fakeJiraToken);
    expect((await scene.state()).json()).toEqual({ registered: false });
  });

  it.each(['register', 'rotate'] as const)(
    'keep the working secret when %s is refused',
    async (change) => {
      const scene = await Scenes.started();
      await scene.register();
      const first = await scene.stored();
      scene.harness.webhookAdministration.failure = new JiraAdminRequiredError(
        where,
      );

      const refused = await scene[change]();

      expect(refused.statusCode).toBe(403);
      expect(await scene.stored()).toEqual(first);
    },
  );

  it.each([
    {
      failure: new SiteCredentialsRejectedError(where),
      status: 422,
      code: 'JIRA_CREDENTIALS_REJECTED',
    },
    {
      failure: new SiteUnavailableError(where),
      status: 502,
      code: 'JIRA_SITE_UNAVAILABLE',
    },
  ])('answer $status for $failure.name', async (refusal) => {
    const scene = await Scenes.started();
    scene.harness.webhookAdministration.failure = refusal.failure;

    const refused = await scene.register();

    expect(refused.statusCode).toBe(refusal.status);
    expect(refused.json()).toMatchObject({ code: refusal.code });
  });
});

describe('jira site webhook routes about someone else’s site', () => {
  it.each(['state', 'register', 'rotate'] as const)(
    'answer 404 to %s from another workspace',
    async (call) => {
      const scene = await Scenes.started();

      const refused = await scene[call]({ userId: graceId });

      expect(refused.statusCode).toBe(404);
      expect(refused.json()).toMatchObject({ code: 'JIRA_SITE_NOT_FOUND' });
      expect(scene.harness.webhookAdministration.changes).toEqual([]);
    },
  );

  it.each(['state', 'register', 'rotate'] as const)(
    'answer 404 to %s from another admin of the same workspace',
    async (call) => {
      const scene = await Scenes.started();
      scene.harness.join({
        userId: graceId,
        workspaceId: foundingWorkspaceId,
        role: 'owner',
      });
      const headers = ConnectionsHarness.cookie(graceId, foundingWorkspaceId);
      const app = await scene.harness.start();
      const url = `/api/jira/sites/${scene.siteId}/webhook`;

      const refused = await app.inject({
        method: call === 'state' ? 'GET' : 'POST',
        url: call === 'rotate' ? `${url}/rotate` : url,
        headers,
      });

      expect(refused.statusCode).toBe(404);
      expect(scene.harness.webhookAdministration.changes).toEqual([]);
    },
  );
});

describe('jira site webhook routes access', () => {
  it('let a member without connections:manage read but not change', async () => {
    const scene = await Scenes.started();
    scene.harness.join({
      userId: adaId,
      workspaceId: foundingWorkspaceId,
      role: 'member',
    });

    const statuses = [
      (await scene.state()).statusCode,
      (await scene.register()).statusCode,
      (await scene.rotate()).statusCode,
    ];

    expect(statuses).toEqual([200, 403, 403]);
    expect(scene.harness.webhookAdministration.changes).toEqual([]);
  });

  it('count changes against the site rate limit', async () => {
    const scene = await Scenes.started();

    const statuses: number[] = [];
    for (let count = 0; count < 10; count += 1) {
      statuses.push((await scene.register()).statusCode);
    }

    expect(statuses).toEqual([...Array<number>(9).fill(201), 429]);
  });
});
