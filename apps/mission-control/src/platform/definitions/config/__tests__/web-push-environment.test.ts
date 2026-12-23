import { describe, expect, it } from 'vitest';

import { ArtifactStorageEnvironmentValues } from '#src/platform/definitions/artifact-storage/__tests__/support/artifact-storage-environment-values.ts';
import { WebPushEnvironmentValues } from '#src/platform/definitions/config/__tests__/support/web-push-environment-values.ts';
import { AppConfig } from '#src/platform/definitions/config/app-config.ts';
import { ConfigError } from '#src/platform/errors.ts';

const webPushEnv = WebPushEnvironmentValues.environment();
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
  ...ArtifactStorageEnvironmentValues.environment(),
  NODE_ENV: 'production',
  BETTER_AUTH_URL: 'https://dash.doublel.studio/mc',
};
const developmentEnv = {
  ...baseEnv,
  NODE_ENV: 'development',
  BETTER_AUTH_URL: 'http://localhost:3000',
};

describe('AppConfig web push in production', () => {
  it('reads the VAPID keys and contact', () => {
    expect(new AppConfig({ ...productionEnv, ...webPushEnv }).webPush).toEqual({
      publicKey: WebPushEnvironmentValues.PUBLIC_KEY,
      privateKey: WebPushEnvironmentValues.PRIVATE_KEY,
      subject: 'https://dash.doublel.studio',
    });
  });

  it('refuses to start without the keys', () => {
    expect(() => new AppConfig(productionEnv)).toThrow(
      /Production needs web push/u,
    );
  });

  it.each(Object.keys(webPushEnv))('refuses to start with %s empty', (name) => {
    expect(
      () => new AppConfig({ ...productionEnv, ...webPushEnv, [name]: '' }),
    ).toThrow(/or none of them/u);
  });
});

describe('AppConfig web push outside production', () => {
  it('is off when unconfigured', () => {
    expect(new AppConfig(developmentEnv).webPush).toBeNull();
  });

  it('is on when configured', () => {
    expect(
      new AppConfig({ ...developmentEnv, ...webPushEnv }).webPush,
    ).not.toBeNull();
  });

  it('refuses half the settings', () => {
    expect(
      () =>
        new AppConfig({
          ...developmentEnv,
          WEB_PUSH_VAPID_PUBLIC_KEY: webPushEnv['WEB_PUSH_VAPID_PUBLIC_KEY'],
        }),
    ).toThrow(/or none of them/u);
  });
});

describe('AppConfig web push values', () => {
  it.each([
    ['WEB_PUSH_VAPID_PUBLIC_KEY', 'short'],
    ['WEB_PUSH_VAPID_PRIVATE_KEY', 'short'],
    ['WEB_PUSH_SUBJECT', 'ops at example.com'],
    ['WEB_PUSH_SUBJECT', 'http://example.com'],
  ])('rejects a malformed %s', (name, value) => {
    expect(
      () => new AppConfig({ ...productionEnv, ...webPushEnv, [name]: value }),
    ).toThrow(ConfigError);
  });

  it('accepts a mailto: contact', () => {
    const config = new AppConfig({
      ...productionEnv,
      ...webPushEnv,
      WEB_PUSH_SUBJECT: 'mailto:ops@example.com',
    });

    expect(config.webPush?.subject).toBe('mailto:ops@example.com');
  });
});
