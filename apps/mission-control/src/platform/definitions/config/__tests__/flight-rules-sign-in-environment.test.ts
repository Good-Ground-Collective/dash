import { describe, expect, it } from 'vitest';

import { ArtifactStorageEnvironmentValues } from '#src/platform/definitions/artifact-storage/__tests__/support/artifact-storage-environment-values.ts';
import { ApnsEnvironmentValues } from '#src/platform/definitions/config/__tests__/support/apns-environment-values.ts';
import { FlightRulesSignInEnvironmentValues } from '#src/platform/definitions/config/__tests__/support/flight-rules-sign-in-environment-values.ts';
import { WebPushEnvironmentValues } from '#src/platform/definitions/config/__tests__/support/web-push-environment-values.ts';
import { AppConfig } from '#src/platform/definitions/config/app-config.ts';

const signInEnv = FlightRulesSignInEnvironmentValues.environment();
const emptySignInEnv = {
  FLIGHT_RULES_ATLASSIAN_CLIENT_ID: '',
  FLIGHT_RULES_ATLASSIAN_CLIENT_SECRET: '',
  FLIGHT_RULES_LOGIN_SECRET: '',
};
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
const sharedSecret = 'one-secret-used-twice-that-is-long-enough';

describe('AppConfig flight-rules sign-in', () => {
  it('boots in production with the service off when none is set', () => {
    expect(new AppConfig(productionEnv).flightRulesSignIn).toBeNull();
  });

  it('counts empty values as unset in production', () => {
    const config = new AppConfig({ ...productionEnv, ...emptySignInEnv });

    expect(config.flightRulesSignIn).toBeNull();
  });

  it('reads the Atlassian app and the login secret', () => {
    const config = new AppConfig({ ...productionEnv, ...signInEnv });

    expect(config.flightRulesSignIn).toEqual({
      clientId: FlightRulesSignInEnvironmentValues.CLIENT_ID,
      clientSecret: FlightRulesSignInEnvironmentValues.CLIENT_SECRET,
      loginSecret: FlightRulesSignInEnvironmentValues.LOGIN_SECRET,
    });
  });

  it.each(Object.keys(signInEnv))(
    'refuses to start with only %s empty, and names it',
    (name) => {
      expect(
        () => new AppConfig({ ...productionEnv, ...signInEnv, [name]: '' }),
      ).toThrow(new RegExp(`Also set ${name} for`, 'u'));
    },
  );

  it.each([
    [
      'FLIGHT_RULES_ATLASSIAN_CLIENT_ID',
      'FLIGHT_RULES_ATLASSIAN_CLIENT_SECRET, FLIGHT_RULES_LOGIN_SECRET',
    ],
    [
      'FLIGHT_RULES_ATLASSIAN_CLIENT_SECRET',
      'FLIGHT_RULES_ATLASSIAN_CLIENT_ID, FLIGHT_RULES_LOGIN_SECRET',
    ],
    [
      'FLIGHT_RULES_LOGIN_SECRET',
      'FLIGHT_RULES_ATLASSIAN_CLIENT_ID, FLIGHT_RULES_ATLASSIAN_CLIENT_SECRET',
    ],
  ] as const)(
    'names both missing variables when only %s is set',
    (name, missing) => {
      expect(
        () => new AppConfig({ ...developmentEnv, [name]: signInEnv[name] }),
      ).toThrow(new RegExp(`Also set ${missing} for`, 'u'));
    },
  );
});

describe('AppConfig flight-rules login secret', () => {
  it('accepts 32 characters', () => {
    const config = new AppConfig({
      ...developmentEnv,
      ...signInEnv,
      FLIGHT_RULES_LOGIN_SECRET: 'x'.repeat(32),
    });

    expect(config.flightRulesSignIn).not.toBeNull();
  });

  it('refuses 31 characters', () => {
    expect(
      () =>
        new AppConfig({
          ...developmentEnv,
          ...signInEnv,
          FLIGHT_RULES_LOGIN_SECRET: 'x'.repeat(31),
        }),
    ).toThrow(/at least 32 characters/u);
  });
});

describe('AppConfig flight-rules login secret reuse', () => {
  it.each([
    ['BETTER_AUTH_SECRET', sharedSecret, {}],
    ['DATABASE_URL', baseEnv.DATABASE_URL, {}],
    ['PROJECTS_TOKEN_SECRET', sharedSecret, {}],
    ['JIRA_TOKEN_SECRET', sharedSecret, {}],
    ['GITHUB_GUEST_TOKEN_SECRET', sharedSecret, {}],
    ['AGENT_APP_KEY_SECRET', sharedSecret, {}],
    ['CLAUDE_TOKEN_SECRET', sharedSecret, {}],
    ['GITHUB_APP_CLIENT_SECRET', sharedSecret, {}],
    ['GITHUB_APP_PRIVATE_KEY', sharedSecret, {}],
    ['GITHUB_WEBHOOK_SECRET', sharedSecret, {}],
    ['OPENAI_API_KEY', sharedSecret, {}],
    [
      'WEB_PUSH_VAPID_PRIVATE_KEY',
      'v'.repeat(43),
      WebPushEnvironmentValues.environment(),
    ],
    [
      'APNS_PRIVATE_KEY',
      ApnsEnvironmentValues.PRIVATE_KEY,
      ApnsEnvironmentValues.environment(),
    ],
    [
      'ARTIFACT_S3_ACCESS_KEY_ID',
      sharedSecret,
      ArtifactStorageEnvironmentValues.environment(),
    ],
    [
      'ARTIFACT_S3_SECRET_ACCESS_KEY',
      sharedSecret,
      ArtifactStorageEnvironmentValues.environment(),
    ],
    ['FLIGHT_RULES_ATLASSIAN_CLIENT_SECRET', sharedSecret, {}],
  ])('refuses a login secret that is also %s', (name, secret, feature) => {
    expect(
      () =>
        new AppConfig({
          ...developmentEnv,
          ...signInEnv,
          ...feature,
          [name]: secret,
          FLIGHT_RULES_LOGIN_SECRET: secret,
        }),
    ).toThrow(new RegExp(`must differ from ${name}:`, 'u'));
  });
});
