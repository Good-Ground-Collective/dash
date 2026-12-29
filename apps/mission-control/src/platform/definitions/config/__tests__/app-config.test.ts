import { readFile } from 'node:fs/promises';
import { parseEnv } from 'node:util';

import { describe, expect, it } from 'vitest';

import { ServiceEnvironmentValues } from '#src/platform/definitions/config/__tests__/support/service-environment-values.ts';
import {
  AppConfig,
  developmentAuthSecret,
} from '#src/platform/definitions/config/app-config.ts';
import { ConfigError } from '#src/platform/errors.ts';

const databaseUrl = 'postgres://dash:dash@127.0.0.1:54329/mission_control';
const githubAppEnv = {
  GITHUB_APP_ID: '5947367',
  GITHUB_APP_SLUG: 'good-ground-dash',
  GITHUB_APP_CLIENT_ID: 'Iv23-client',
  GITHUB_APP_CLIENT_SECRET: 'client-secret',
  GITHUB_APP_PRIVATE_KEY: 'pem',
  GITHUB_WEBHOOK_SECRET: 'webhook-secret',
};
const productionEnvWithoutGithub = {
  NODE_ENV: 'production',
  DATABASE_URL: databaseUrl,
  BETTER_AUTH_SECRET: 'production-secret-that-is-long-enough',
  PROJECTS_TOKEN_SECRET: 'projects-token-secret-that-is-long-enough',
  JIRA_TOKEN_SECRET: 'jira-token-secret-that-is-long-enough-here',
  GITHUB_GUEST_TOKEN_SECRET: 'github-guest-token-secret-long-enough-x',
  AGENT_APP_KEY_SECRET: 'agent-app-key-secret-that-is-long-enough',
  CLAUDE_TOKEN_SECRET: 'claude-token-secret-that-is-long-enough',
  BETTER_AUTH_URL: 'https://dash.doublel.studio/mc',
};
const serviceEnv = ServiceEnvironmentValues.environment();
const productionEnv = {
  ...productionEnvWithoutGithub,
  ...githubAppEnv,
  ...serviceEnv,
};
const developmentEnv = {
  ...productionEnvWithoutGithub,
  NODE_ENV: 'development',
  BETTER_AUTH_URL: 'http://localhost:3000',
};

describe('AppConfig', () => {
  it('fails fast when a required variable is missing', () => {
    expect(() => new AppConfig({ NODE_ENV: 'production' })).toThrow(
      ConfigError,
    );
  });

  it('rejects a database URL that is not Postgres', () => {
    expect(
      () =>
        new AppConfig({
          ...productionEnv,
          DATABASE_URL: 'mysql://127.0.0.1/db',
        }),
    ).toThrow(ConfigError);
  });

  it('rejects a local web origin with a trailing slash', () => {
    expect(
      () =>
        new AppConfig({
          ...developmentEnv,
          DEV_WEB_ORIGIN: 'http://localhost:5173/',
        }),
    ).toThrow(ConfigError);
  });

  it('rejects a blank port instead of binding a random one', () => {
    expect(() => new AppConfig({ ...productionEnv, PORT: '' })).toThrow(
      ConfigError,
    );
  });

  it('allows only the production web origin outside development', () => {
    const config = new AppConfig(productionEnv);

    expect(config.corsOrigins).toEqual(['https://dash.doublel.studio']);
    expect(config.port).toBe(3000);
  });
});

describe('AppConfig auth settings', () => {
  it('runs passkey ceremonies on the production web origin in production', () => {
    expect(new AppConfig(productionEnv).webOrigin).toBe(
      'https://dash.doublel.studio',
    );
  });

  it('runs passkey ceremonies on the local web origin in development', () => {
    expect(new AppConfig(developmentEnv).webOrigin).toBe(
      'http://localhost:5173',
    );
  });

  it('keeps secure auth cookies host-only on the web app host in production', () => {
    const config = new AppConfig(productionEnv);

    expect(config.secureCookies).toBe(true);
    expect(config.authBaseUrl).toBe('https://dash.doublel.studio/mc');
  });

  it('keeps auth cookies host-only and non-secure in development', () => {
    const config = new AppConfig(developmentEnv);

    expect(config.secureCookies).toBe(false);
  });

  it('rejects an auth secret shorter than 32 characters', () => {
    expect(
      () => new AppConfig({ ...productionEnv, BETTER_AUTH_SECRET: 'short' }),
    ).toThrow(ConfigError);
  });
});

describe('AppConfig projects token secret', () => {
  it('is required in production', () => {
    const { PROJECTS_TOKEN_SECRET: omitted, ...withoutSecret } = productionEnv;

    expect(omitted).toBeDefined();
    expect(() => new AppConfig(withoutSecret)).toThrow(ConfigError);
    expect(
      () => new AppConfig({ ...withoutSecret, PROJECTS_TOKEN_SECRET: '' }),
    ).toThrow(ConfigError);
  });

  it('is optional outside production, where the tokens are off', () => {
    const { PROJECTS_TOKEN_SECRET: secret, ...withoutSecret } = developmentEnv;

    expect(new AppConfig(withoutSecret).projectsTokenSecret).toBeNull();
    expect(new AppConfig(developmentEnv).projectsTokenSecret).toBe(secret);
  });

  it('refuses a short secret and the auth secret itself', () => {
    expect(
      () => new AppConfig({ ...productionEnv, PROJECTS_TOKEN_SECRET: 'short' }),
    ).toThrow(ConfigError);
    expect(
      () =>
        new AppConfig({
          ...productionEnv,
          PROJECTS_TOKEN_SECRET: productionEnv.BETTER_AUTH_SECRET,
        }),
    ).toThrow(ConfigError);
  });
});

describe('AppConfig auth secret', () => {
  it('knows the secret .env.example ships', async () => {
    const example = parseEnv(
      await readFile(
        new URL('../../../../../.env.example', import.meta.url),
        'utf8',
      ),
    );

    expect(example['BETTER_AUTH_SECRET']).toBe(developmentAuthSecret);
  });

  it('refuses the public development secret in production', () => {
    expect(
      () =>
        new AppConfig({
          ...productionEnv,
          BETTER_AUTH_SECRET: developmentAuthSecret,
        }),
    ).toThrow(ConfigError);
  });

  it('adds the local web origin in development', () => {
    const config = new AppConfig(developmentEnv);

    expect(config.corsOrigins).toEqual([
      'https://dash.doublel.studio',
      'http://localhost:5173',
    ]);
  });
});

describe('AppConfig production auth URL', () => {
  it('keeps the /mc path prefix Mission Control is served under', () => {
    expect(new AppConfig(productionEnv).authBaseUrl).toBe(
      'https://dash.doublel.studio/mc',
    );
  });

  it.each([
    'https://api.dash.doublel.studio',
    'https://mission-control.example.com',
    'http://dash.doublel.studio/mc',
    'https://dash.doublel.studio/',
    'https://dash.doublel.studio/mc/',
    'https://dash.doublel.studio/mc?x=1',
    'https://dash.doublel.studio/mc#x',
  ])(
    'rejects %s, which is not the web app host over https with an optional path prefix',
    (authUrl) => {
      expect(
        () => new AppConfig({ ...productionEnv, BETTER_AUTH_URL: authUrl }),
      ).toThrow(ConfigError);
    },
  );
});

describe('AppConfig build', () => {
  it('reads the version and commit bin/image bakes in', () => {
    const config = new AppConfig({
      ...productionEnv,
      APP_VERSION: 'v1.1.1',
      APP_COMMIT: '7615036f0c2b9a8e1d4f5a6b7c8d9e0f1a2b3c4d',
    });

    expect(config.build).toEqual({
      version: 'v1.1.1',
      commit: '7615036f0c2b9a8e1d4f5a6b7c8d9e0f1a2b3c4d',
    });
  });

  it.each([
    ['unset', {}],
    ['blank', { APP_VERSION: ' ', APP_COMMIT: '' }],
  ])('falls back to dev and no commit when %s', (_label, build) => {
    expect(new AppConfig({ ...developmentEnv, ...build }).build).toEqual({
      version: 'dev',
      commit: null,
    });
  });
});

describe('AppConfig GitHub App', () => {
  it('reads the App in production', () => {
    expect(new AppConfig(productionEnv).githubApp).toEqual({
      appId: '5947367',
      slug: 'good-ground-dash',
      clientId: 'Iv23-client',
      clientSecret: 'client-secret',
      privateKey: 'pem',
      webhookSecret: 'webhook-secret',
    });
  });

  it('runs without the App outside production', () => {
    expect(new AppConfig(developmentEnv).githubApp).toBeNull();
  });

  it('refuses to start production without the App', () => {
    expect(
      () => new AppConfig({ ...productionEnvWithoutGithub, ...serviceEnv }),
    ).toThrow(/Production needs the GitHub App/u);
  });

  it('refuses half an App', () => {
    expect(
      () => new AppConfig({ ...developmentEnv, GITHUB_APP_ID: '5947367' }),
    ).toThrow(/or none of them/u);
  });
});

describe('AppConfig briefing', () => {
  const briefingEnv = { ...developmentEnv, OPENAI_API_KEY: 'sk-test' };
  const customBriefing = {
    OPENAI_API_KEY: 'sk-custom',
    BRIEFING_MODEL: 'gpt-custom',
    BRIEFING_INPUT_USD_PER_MTOK: '1.25',
    BRIEFING_CACHED_INPUT_USD_PER_MTOK: '0.125',
    BRIEFING_OUTPUT_USD_PER_MTOK: '10',
    BRIEFING_MONTHLY_BUDGET_USD: '25.5',
    BRIEFING_MAX_OUTPUT_TOKENS: '2000',
  };

  it.each([
    ['development', developmentEnv],
    ['production', productionEnv],
  ])('is off in %s when the API key is unset', (_label, env) => {
    expect(new AppConfig(env).briefing).toBeNull();
  });

  it.each([
    ['production', productionEnv],
    ['development', developmentEnv],
  ])('treats an empty API key as unset in %s', (_name, base) => {
    const config = new AppConfig({ ...base, OPENAI_API_KEY: '' });

    expect(config.briefing).toBeNull();
  });

  it('uses the verified defaults when only the key is set', () => {
    expect(new AppConfig(briefingEnv).briefing).toEqual({
      apiKey: 'sk-test',
      model: 'gpt-6-luna',
      prices: {
        inputUsdPerMTok: 0.1,
        cachedInputUsdPerMTok: 0.01,
        outputUsdPerMTok: 0.5,
      },
      models: [expect.objectContaining({ model: 'gpt-6-luna' })],
      maxOutputTokens: 4000,
    });
  });

  it('reads a full custom group', () => {
    expect(
      new AppConfig({ ...developmentEnv, ...customBriefing }).briefing,
    ).toEqual({
      apiKey: 'sk-custom',
      model: 'gpt-custom',
      prices: {
        inputUsdPerMTok: 1.25,
        cachedInputUsdPerMTok: 0.125,
        outputUsdPerMTok: 10,
      },
      models: [expect.objectContaining({ model: 'gpt-custom' })],
      maxOutputTokens: 2000,
    });
  });
});

describe('AppConfig briefing validation', () => {
  const briefingEnv = { ...developmentEnv, OPENAI_API_KEY: 'sk-test' };

  it.each([
    ['BRIEFING_INPUT_USD_PER_MTOK', 'cheap'],
    ['BRIEFING_CACHED_INPUT_USD_PER_MTOK', 'cheap'],
    ['BRIEFING_OUTPUT_USD_PER_MTOK', 'cheap'],
    ['BRIEFING_MONTHLY_BUDGET_USD', 'lots'],
    ['BRIEFING_MONTHLY_BUDGET_USD', '-5'],
    ['BRIEFING_MAX_OUTPUT_TOKENS', '0'],
    ['BRIEFING_MAX_OUTPUT_TOKENS', '-1'],
    ['BRIEFING_MAX_OUTPUT_TOKENS', '1.5'],
    ['BRIEFING_MAX_OUTPUT_TOKENS', 'many'],
    ['BRIEFING_MODEL', ''],
  ])('rejects %s=%j and names the variable', (name, value) => {
    const build = (): AppConfig =>
      new AppConfig({ ...briefingEnv, [name]: value });

    expect(build).toThrow(ConfigError);
    expect(build).toThrow(new RegExp(name, 'u'));
  });
});
