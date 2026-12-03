import { describe, expect, it } from 'vitest';

import { AppConfig } from '#src/platform/definitions/config/app-config.ts';

const developmentEnv = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgres://dash:dash@127.0.0.1:54329/mission_control',
  BETTER_AUTH_SECRET: 'production-secret-that-is-long-enough',
  PROJECTS_TOKEN_SECRET: 'projects-token-secret-that-is-long-enough',
  BETTER_AUTH_URL: 'http://localhost:3000',
};

describe('GITHUB_REVIEW_BOT_LOGIN through AppConfig', () => {
  it('defaults to the Good Ground review bot', () => {
    expect(new AppConfig(developmentEnv).reviewBotLogin).toBe(
      'ggc-flight-rules-review',
    );
  });

  it('takes the login from GITHUB_REVIEW_BOT_LOGIN', () => {
    const config = new AppConfig({
      ...developmentEnv,
      GITHUB_REVIEW_BOT_LOGIN: 'acme-reviewer',
    });

    expect(config.reviewBotLogin).toBe('acme-reviewer');
  });

  it('lowercases the login and strips the [bot] suffix', () => {
    const config = new AppConfig({
      ...developmentEnv,
      GITHUB_REVIEW_BOT_LOGIN: 'Acme-Reviewer[bot]',
    });

    expect(config.reviewBotLogin).toBe('acme-reviewer');
  });

  it.each(['[bot]', '   ', ' [bot] '])(
    'rejects %j, naming GITHUB_REVIEW_BOT_LOGIN',
    (login) => {
      expect(
        () =>
          new AppConfig({ ...developmentEnv, GITHUB_REVIEW_BOT_LOGIN: login }),
      ).toThrow(/GITHUB_REVIEW_BOT_LOGIN/u);
    },
  );
});
