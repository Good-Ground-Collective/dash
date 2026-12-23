import { generateKeyPairSync } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { ArtifactStorageEnvironmentValues } from '#src/platform/definitions/artifact-storage/__tests__/support/artifact-storage-environment-values.ts';
import { ApnsEnvironmentValues } from '#src/platform/definitions/config/__tests__/support/apns-environment-values.ts';
import { WebPushEnvironmentValues } from '#src/platform/definitions/config/__tests__/support/web-push-environment-values.ts';
import { AppConfig } from '#src/platform/definitions/config/app-config.ts';
import { ConfigError } from '#src/platform/errors.ts';

const apnsEnv = ApnsEnvironmentValues.environment();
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
const developmentEnv = {
  ...baseEnv,
  NODE_ENV: 'development',
  BETTER_AUTH_URL: 'http://localhost:3000',
};
const productionEnv = {
  ...baseEnv,
  ...ArtifactStorageEnvironmentValues.environment(),
  ...WebPushEnvironmentValues.environment(),
  NODE_ENV: 'production',
  BETTER_AUTH_URL: 'https://dash.doublel.studio/mc',
};

describe('AppConfig native push', () => {
  it('is off when unconfigured', () => {
    expect(new AppConfig(developmentEnv).apns).toBeNull();
  });

  it('reads the key and the app identity', () => {
    expect(new AppConfig({ ...developmentEnv, ...apnsEnv }).apns).toEqual({
      keyId: ApnsEnvironmentValues.KEY_ID,
      teamId: ApnsEnvironmentValues.TEAM_ID,
      bundleId: ApnsEnvironmentValues.BUNDLE_ID,
      privateKey: ApnsEnvironmentValues.PRIVATE_KEY.trim(),
    });
  });

  it('counts empty values as unset', () => {
    const empty = Object.fromEntries(
      Object.keys(apnsEnv).map((name) => [name, '']),
    );

    expect(new AppConfig({ ...developmentEnv, ...empty }).apns).toBeNull();
  });

  it.each(Object.keys(apnsEnv))(
    'refuses to start with only %s unset',
    (name) => {
      expect(
        () => new AppConfig({ ...developmentEnv, ...apnsEnv, [name]: '' }),
      ).toThrow(/or none of them/u);
    },
  );

  it('refuses half the settings', () => {
    expect(
      () =>
        new AppConfig({
          ...developmentEnv,
          APNS_KEY_ID: apnsEnv['APNS_KEY_ID'],
        }),
    ).toThrow(/or none of them/u);
  });

  it('restores literal \\n sequences in the key', () => {
    const config = new AppConfig({ ...developmentEnv, ...apnsEnv });

    expect(config.apns?.privateKey).toContain('\n');
    expect(config.apns?.privateKey).not.toContain(String.raw`\n`);
  });

  it('accepts a key with real newlines', () => {
    const config = new AppConfig({
      ...developmentEnv,
      ...apnsEnv,
      APNS_PRIVATE_KEY: ApnsEnvironmentValues.PRIVATE_KEY,
    });

    expect(config.apns).not.toBeNull();
  });
});

describe('AppConfig native push values', () => {
  it.each([
    ['APNS_PRIVATE_KEY', 'not a pem'],
    ['APNS_KEY_ID', 'short'],
    ['APNS_TEAM_ID', 'lowercase01'],
    ['APNS_BUNDLE_ID', 'nodots'],
  ])('rejects a malformed %s', (name, value) => {
    expect(
      () => new AppConfig({ ...developmentEnv, ...apnsEnv, [name]: value }),
    ).toThrow(ConfigError);
  });

  it('rejects an APNs key that is not an EC P-256 key', () => {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

    expect(
      () =>
        new AppConfig({
          ...developmentEnv,
          ...apnsEnv,
          APNS_PRIVATE_KEY: pem,
        }),
    ).toThrow(/APNS_PRIVATE_KEY/u);
  });
});

describe('AppConfig native push in production', () => {
  it('boots in production without APNs', () => {
    expect(new AppConfig(productionEnv).apns).toBeNull();
  });

  it('boots in production with APNs', () => {
    expect(new AppConfig({ ...productionEnv, ...apnsEnv }).apns).not.toBeNull();
  });
});
