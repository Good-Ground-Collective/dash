import { describe, expect, it } from 'vitest';

import { ArtifactStorageEnvironmentValues } from '#src/platform/definitions/artifact-storage/__tests__/support/artifact-storage-environment-values.ts';
import { WebPushEnvironmentValues } from '#src/platform/definitions/config/__tests__/support/web-push-environment-values.ts';
import { AppConfig } from '#src/platform/definitions/config/app-config.ts';
import { ConfigError } from '#src/platform/errors.ts';

const artifactEnv = ArtifactStorageEnvironmentValues.environment();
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
  NODE_ENV: 'production',
  BETTER_AUTH_URL: 'https://dash.doublel.studio/mc',
};
const developmentEnv = {
  ...baseEnv,
  NODE_ENV: 'development',
  BETTER_AUTH_URL: 'http://localhost:3000',
};

describe('AppConfig artifact storage in production', () => {
  it('reads the bucket, its key and the artifact origin', () => {
    expect(
      new AppConfig({ ...productionEnv, ...artifactEnv }).artifactStorage,
    ).toEqual({
      endpoint: 'https://us-southeast-1.linodeobjects.com',
      region: 'us-southeast-1',
      bucket: 'dash-artifacts',
      accessKeyId: 'test-access-key-id',
      secretAccessKey: 'test-secret-access-key',
      origin: 'https://artifacts.doublel.studio',
    });
  });

  it('refuses to start without the variables', () => {
    expect(() => new AppConfig(productionEnv)).toThrow(
      /Production needs artifact storage/u,
    );
  });

  it.each(Object.keys(artifactEnv))(
    'refuses to start with %s empty',
    (name) => {
      expect(
        () => new AppConfig({ ...productionEnv, ...artifactEnv, [name]: '' }),
      ).toThrow(/or none of them/u);
    },
  );
});

describe('AppConfig artifact storage outside production', () => {
  it('is off when unconfigured', () => {
    expect(new AppConfig(developmentEnv).artifactStorage).toBeNull();
  });

  it('is on when configured', () => {
    expect(
      new AppConfig({ ...developmentEnv, ...artifactEnv }).artifactStorage
        ?.bucket,
    ).toBe('dash-artifacts');
  });

  it('refuses a partial configuration', () => {
    expect(
      () =>
        new AppConfig({
          ...developmentEnv,
          ARTIFACT_S3_BUCKET: artifactEnv.ARTIFACT_S3_BUCKET,
        }),
    ).toThrow(/or none of them/u);
  });
});

describe('AppConfig artifact storage values', () => {
  it.each([
    ['ARTIFACT_S3_ENDPOINT', 'us-southeast-1.linodeobjects.com'],
    ['ARTIFACT_S3_ENDPOINT', 'https://us-southeast-1.linodeobjects.com/'],
    ['ARTIFACT_ORIGIN', 'https://artifacts.doublel.studio/path'],
    ['ARTIFACT_ORIGIN', 'artifacts.doublel.studio'],
  ])('rejects a malformed %s', (name, value) => {
    expect(
      () => new AppConfig({ ...developmentEnv, ...artifactEnv, [name]: value }),
    ).toThrow(ConfigError);
  });
});
