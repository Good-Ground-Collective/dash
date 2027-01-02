import { afterEach, describe, expect, it, vi } from 'vitest';

import { IntegrationsModule } from '#src/integrations/module.ts';
import { ForgeCaller } from '#src/jira-app/__tests__/support/forge-caller.ts';
import { JiraAppModule } from '#src/jira-app/module.ts';
import { ArtifactStorageEnvironmentValues } from '#src/platform/definitions/artifact-storage/__tests__/support/artifact-storage-environment-values.ts';
import { WebPushEnvironmentValues } from '#src/platform/definitions/config/__tests__/support/web-push-environment-values.ts';
import { AppConfig } from '#src/platform/definitions/config/app-config.ts';
import { inventoryEnvironment } from '#src/platform/exposures/http/__tests__/support/inventory-environment.ts';
import { UnconnectedDatabase } from '#src/platform/exposures/http/__tests__/support/unconnected-database.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';

const productionEnvironment = {
  ...inventoryEnvironment,
  ...ArtifactStorageEnvironmentValues.environment(),
  ...WebPushEnvironmentValues.environment(),
  NODE_ENV: 'production',
  BETTER_AUTH_URL: 'https://dash.doublel.studio/mc',
  PROJECTS_TOKEN_SECRET: 'projects-token-secret-that-is-long-enough',
  GITHUB_GUEST_TOKEN_SECRET: 'github-guest-token-secret-long-enough-x',
  AGENT_APP_KEY_SECRET: 'agent-app-key-secret-that-is-long-enough',
  CLAUDE_TOKEN_SECRET: 'claude-token-secret-that-is-long-enough',
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('JiraAppModule without the app’s id', () => {
  it.each([
    ['unset', undefined],
    ['empty', ''],
  ])(
    'starts in production with no address, the id %s',
    async (_title, appId) => {
      const config = new AppConfig({
        ...productionEnvironment,
        JIRA_APP_ID: appId,
      });
      const module = new JiraAppModule({
        settings: config.jiraApp,
        database: new UnconnectedDatabase(),
        integrations: new IntegrationsModule({ githubApp: null }),
      });

      const app = await new HttpServer({
        config: {
          corsOrigins: config.corsOrigins,
          environment: 'production',
          logLevel: 'silent',
        },
        modules: [module],
      }).build();
      module.registerWorkflows();
      await module.activate();
      const statuses = await Promise.all(
        ['events', 'token', 'uninstall'].map(async (address) => {
          const response = await app.inject({
            method: 'POST',
            url: `/integrations/jira/app/${address}`,
          });
          return response.statusCode;
        }),
      );
      await app.close();

      expect(statuses).toEqual([404, 404, 404]);
    },
  );
});

describe('JiraAppModule when Atlassian’s keys can’t be had', () => {
  it('answers 503, so Atlassian tries again', async () => {
    vi.stubGlobal('fetch', async () => new Response('', { status: 500 }));
    const module = new JiraAppModule({
      settings: new AppConfig(inventoryEnvironment).jiraApp,
      database: new UnconnectedDatabase(),
      integrations: new IntegrationsModule({ githubApp: null }),
    });
    const app = await new HttpServer({
      config: { corsOrigins: [], environment: 'test', logLevel: 'silent' },
      modules: [module],
    }).build();

    const response = await app.inject({
      method: 'POST',
      url: '/integrations/jira/app/events',
      headers: new ForgeCaller().headers({ installationId: 'unchecked' }),
    });
    await app.close();

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      code: 'JIRA_APP_KEYS_UNREACHABLE',
    });
    expect(response.headers['cache-control']).toBe('no-store');
  });
});
