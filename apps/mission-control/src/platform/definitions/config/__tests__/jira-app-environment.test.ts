import { describe, expect, it } from 'vitest';

import { ArtifactStorageEnvironmentValues } from '#src/platform/definitions/artifact-storage/__tests__/support/artifact-storage-environment-values.ts';
import { WebPushEnvironmentValues } from '#src/platform/definitions/config/__tests__/support/web-push-environment-values.ts';
import { AppConfig } from '#src/platform/definitions/config/app-config.ts';

const appId = 'ari:cloud:ecosystem::app/00000000-0000-4000-8000-000000000001';
const installUrl = 'https://developer.atlassian.com/console/install/synthetic';
const tokenSecret = 'jira-token-secret-that-is-long-enough-here';
const productionEnv = {
  ...ArtifactStorageEnvironmentValues.environment(),
  ...WebPushEnvironmentValues.environment(),
  NODE_ENV: 'production',
  BETTER_AUTH_URL: 'https://dash.doublel.studio/mc',
  DATABASE_URL: 'postgres://dash:dash@127.0.0.1:5432/mission_control',
  BETTER_AUTH_SECRET: 'production-secret-that-is-long-enough',
  PROJECTS_TOKEN_SECRET: 'projects-token-secret-that-is-long-enough',
  JIRA_TOKEN_SECRET: tokenSecret,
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
const developmentEnv = {
  NODE_ENV: 'development',
  BETTER_AUTH_URL: 'http://localhost:3000',
  DATABASE_URL: productionEnv.DATABASE_URL,
  BETTER_AUTH_SECRET: productionEnv.BETTER_AUTH_SECRET,
};

describe('AppConfig Jira app', () => {
  it.each([
    ['unset', {}],
    ['empty', { JIRA_APP_ID: '', JIRA_APP_ENVIRONMENT: '' }],
  ])('has no app in production with the id %s', (_title, variables) => {
    const config = new AppConfig({ ...productionEnv, ...variables });

    expect(config.jiraApp).toBeNull();
  });

  it('needs no token secret outside production without the id', () => {
    expect(new AppConfig(developmentEnv).jiraApp).toBeNull();
  });

  it.each([
    ['unset', undefined],
    ['empty', ''],
  ])(
    'takes production calls with the environment %s',
    (_title, environment) => {
      const config = new AppConfig({
        ...productionEnv,
        JIRA_APP_ID: appId,
        JIRA_APP_ENVIRONMENT: environment,
      });

      expect(config.jiraApp).toEqual({
        appId,
        environment: 'PRODUCTION',
        tokenSecret,
        installUrl: null,
      });
    },
  );

  it('takes the environment the settings name', () => {
    const config = new AppConfig({
      ...productionEnv,
      JIRA_APP_ID: appId,
      JIRA_APP_ENVIRONMENT: 'STAGING',
    });

    expect(config.jiraApp?.environment).toBe('STAGING');
  });

  it('refuses the id without the token secret, and names it', () => {
    expect(
      () => new AppConfig({ ...developmentEnv, JIRA_APP_ID: appId }),
    ).toThrow(/JIRA_APP_ID needs JIRA_TOKEN_SECRET/u);
  });

  it.each([
    ['JIRA_APP_ID', '00000000-0000-4000-8000-000000000001'],
    ['JIRA_APP_ENVIRONMENT', 'production'],
  ])('refuses a %s of the wrong shape', (name, value) => {
    expect(
      () =>
        new AppConfig({
          ...productionEnv,
          JIRA_APP_ID: appId,
          [name]: value,
        }),
    ).toThrow(new RegExp(name, 'u'));
  });
});

describe('AppConfig Jira app install link', () => {
  it.each([
    ['as given', installUrl, installUrl],
    ['as none when empty', '', null],
  ])('takes the install link %s', (_title, value, installed) => {
    const config = new AppConfig({
      ...productionEnv,
      JIRA_APP_ID: appId,
      JIRA_APP_INSTALL_URL: value,
    });

    expect(config.jiraApp?.installUrl).toBe(installed);
  });

  it('has no app from an install link alone', () => {
    const config = new AppConfig({
      ...productionEnv,
      JIRA_APP_INSTALL_URL: installUrl,
    });

    expect(config.jiraApp).toBeNull();
  });

  it('refuses one that is not https', () => {
    expect(
      () =>
        new AppConfig({
          ...productionEnv,
          JIRA_APP_ID: appId,
          JIRA_APP_INSTALL_URL:
            'http://developer.atlassian.com/console/install',
        }),
    ).toThrow(/JIRA_APP_INSTALL_URL/u);
  });
});
