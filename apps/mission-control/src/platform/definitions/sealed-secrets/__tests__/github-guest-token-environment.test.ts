import { describe, expect, it } from 'vitest';

import { ArtifactStorageEnvironmentValues } from '#src/platform/definitions/artifact-storage/__tests__/support/artifact-storage-environment-values.ts';
import { WebPushEnvironmentValues } from '#src/platform/definitions/config/__tests__/support/web-push-environment-values.ts';
import { AppConfig } from '#src/platform/definitions/config/app-config.ts';
import { ConfigError } from '#src/platform/errors.ts';

const baseEnv = {
  DATABASE_URL: 'postgres://dash:dash@127.0.0.1:54329/mission_control',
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
const productionEnv = {
  ...baseEnv,
  ...WebPushEnvironmentValues.environment(),
  ...ArtifactStorageEnvironmentValues.environment(),
  NODE_ENV: 'production',
  BETTER_AUTH_URL: 'https://dash.doublel.studio/mc',
};
const developmentEnv = {
  ...baseEnv,
  NODE_ENV: 'development',
  BETTER_AUTH_URL: 'http://localhost:3000',
};

describe('AppConfig GitHub guest token secret', () => {
  it('is read from the environment', () => {
    expect(new AppConfig(productionEnv).githubGuestTokenSecret).toBe(
      productionEnv.GITHUB_GUEST_TOKEN_SECRET,
    );
  });

  it('is required in production', () => {
    const { GITHUB_GUEST_TOKEN_SECRET: omitted, ...withoutSecret } =
      productionEnv;

    expect(omitted).toBeDefined();
    expect(() => new AppConfig(withoutSecret)).toThrow(ConfigError);
    expect(
      () => new AppConfig({ ...withoutSecret, GITHUB_GUEST_TOKEN_SECRET: '' }),
    ).toThrow(ConfigError);
  });

  it('is optional outside production, where the guest connections are off', () => {
    const { GITHUB_GUEST_TOKEN_SECRET: secret, ...withoutSecret } =
      developmentEnv;

    expect(new AppConfig(withoutSecret).githubGuestTokenSecret).toBeNull();
    expect(new AppConfig(developmentEnv).githubGuestTokenSecret).toBe(secret);
  });
});

describe('AppConfig GitHub guest token secret validity', () => {
  it('refuses a short secret', () => {
    expect(
      () =>
        new AppConfig({ ...productionEnv, GITHUB_GUEST_TOKEN_SECRET: 'short' }),
    ).toThrow(ConfigError);
  });

  it('refuses the auth secret and the Projects token secret in its place', () => {
    expect(
      () =>
        new AppConfig({
          ...productionEnv,
          GITHUB_GUEST_TOKEN_SECRET: productionEnv.BETTER_AUTH_SECRET,
        }),
    ).toThrow(ConfigError);
    expect(
      () =>
        new AppConfig({
          ...productionEnv,
          GITHUB_GUEST_TOKEN_SECRET: productionEnv.PROJECTS_TOKEN_SECRET,
        }),
    ).toThrow(ConfigError);
    expect(
      () =>
        new AppConfig({
          ...productionEnv,
          GITHUB_GUEST_TOKEN_SECRET: productionEnv.JIRA_TOKEN_SECRET,
        }),
    ).toThrow(ConfigError);
  });

  it('is refused as the Jira or Projects token secret too', () => {
    expect(
      () =>
        new AppConfig({
          ...productionEnv,
          JIRA_TOKEN_SECRET: productionEnv.GITHUB_GUEST_TOKEN_SECRET,
        }),
    ).toThrow(ConfigError);
    expect(
      () =>
        new AppConfig({
          ...productionEnv,
          PROJECTS_TOKEN_SECRET: productionEnv.GITHUB_GUEST_TOKEN_SECRET,
        }),
    ).toThrow(ConfigError);
  });
});
