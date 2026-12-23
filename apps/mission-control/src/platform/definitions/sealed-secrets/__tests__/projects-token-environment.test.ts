import { describe, expect, it } from 'vitest';

import { ArtifactStorageEnvironmentValues } from '#src/platform/definitions/artifact-storage/__tests__/support/artifact-storage-environment-values.ts';
import { WebPushEnvironmentValues } from '#src/platform/definitions/config/__tests__/support/web-push-environment-values.ts';
import { AppConfig } from '#src/platform/definitions/config/app-config.ts';

const productionEnv = {
  ...WebPushEnvironmentValues.environment(),
  ...ArtifactStorageEnvironmentValues.environment(),
  NODE_ENV: 'production',
  DATABASE_URL: 'postgres://dash:dash@127.0.0.1:54329/mission_control',
  BETTER_AUTH_URL: 'https://dash.doublel.studio/mc',
  BETTER_AUTH_SECRET: 'production-secret-that-is-long-enough',
  PROJECTS_TOKEN_SECRET: 'projects-token-secret-that-is-long-enough',
  JIRA_TOKEN_SECRET: 'jira-token-secret-that-is-long-enough-here',
  GITHUB_GUEST_TOKEN_SECRET: 'github-guest-token-secret-long-enough-x',
  AGENT_APP_KEY_SECRET: 'agent-app-key-secret-that-is-long-enough',
  CLAUDE_TOKEN_SECRET: 'claude-token-secret-that-is-long-enough',
  GITHUB_APP_ID: '5947367',
  GITHUB_APP_SLUG: 'good-ground-dash',
  GITHUB_APP_CLIENT_ID: 'Iv23-client',
  GITHUB_APP_CLIENT_SECRET: 'client-secret',
  GITHUB_APP_PRIVATE_KEY: 'pem',
  GITHUB_WEBHOOK_SECRET: 'webhook-secret',
};

describe('AppConfig Projects token secret among the token secrets', () => {
  it('refuses to be the Jira token secret too', () => {
    expect(
      () =>
        new AppConfig({
          ...productionEnv,
          JIRA_TOKEN_SECRET: productionEnv.PROJECTS_TOKEN_SECRET,
        }),
    ).toThrow('PROJECTS_TOKEN_SECRET must differ from JIRA_TOKEN_SECRET');
  });
});
