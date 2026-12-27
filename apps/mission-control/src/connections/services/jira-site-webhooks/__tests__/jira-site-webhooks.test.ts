import { JiraAdminRequiredError } from '@dash/integrations-core';
import { afterEach, describe, expect, it } from 'vitest';

import { fakeJiraSite } from '#src/connections/__tests__/support/jira-site-support.ts';
import { JiraSiteWebhookScene } from '#src/connections/__tests__/support/jira-webhooks/jira-site-webhook-scene.ts';

type Change = 'register' | 'rotate';

const scenes: JiraSiteWebhookScene[] = [];

class Scenes {
  static async started(): Promise<JiraSiteWebhookScene> {
    const scene = await JiraSiteWebhookScene.started();
    scenes.push(scene);
    return scene;
  }
}

afterEach(async () => {
  await Promise.all(scenes.splice(0).map(async (scene) => scene.stop()));
});

describe('overlapping changes to a jira site webhook', () => {
  it.each<{ first: Change; second: Change; registered: boolean }>([
    { first: 'register', second: 'register', registered: false },
    { first: 'rotate', second: 'rotate', registered: true },
    { first: 'rotate', second: 'register', registered: true },
    { first: 'register', second: 'rotate', registered: true },
  ])(
    'leave one webhook and its secret when $second arrives during $first',
    async ({ first, second, registered }) => {
      const scene = await Scenes.started();
      if (registered) {
        await scene.register();
      }
      const site = scene.harness.webhookAdministration;
      const delayed = site.delayNextAnswer();

      const earlier = scene[first]();
      await delayed.taken;
      const later = await scene[second]();
      delayed.answer();
      await earlier;
      const { row, secret } = await scene.stored();

      expect(site.held.size).toBe(1);
      expect(site.held.get(row?.jiraWebhookId ?? '')?.secret).toBe(secret);
      expect(later.statusCode, later.body).toBe(409);
      expect(later.json()).toMatchObject({ code: 'JIRA_WEBHOOK_BUSY' });
    },
  );
});

describe('a jira site webhook change after a failed one', () => {
  it.each<Change>(['register', 'rotate'])(
    'is taken after a failed %s',
    async (change) => {
      const scene = await Scenes.started();
      await scene.register();
      const site = scene.harness.webhookAdministration;
      site.failure = new JiraAdminRequiredError({
        provider: 'jira',
        site: fakeJiraSite,
      });
      const failed = await scene[change]();
      site.failure = undefined;

      const next = await scene[change]();

      expect(failed.statusCode).toBe(403);
      expect(next.statusCode, next.body).toBe(
        change === 'register' ? 201 : 200,
      );
    },
  );
});
