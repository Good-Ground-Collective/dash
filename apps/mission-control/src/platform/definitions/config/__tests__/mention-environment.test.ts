import { describe, expect, it } from 'vitest';

import { AppConfig } from '#src/platform/definitions/config/app-config.ts';

const developmentEnv = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgres://dash:dash@127.0.0.1:54329/mission_control',
  BETTER_AUTH_SECRET: 'production-secret-that-is-long-enough',
  PROJECTS_TOKEN_SECRET: 'projects-token-secret-that-is-long-enough',
  BETTER_AUTH_URL: 'http://localhost:3000',
};

describe('MentionEnvironment through AppConfig', () => {
  const mentionEnv = { ...developmentEnv, OPENAI_API_KEY: 'sk-test' };

  it('is off while the OpenAI key is unset or empty, so no mention is judged', () => {
    expect(new AppConfig(developmentEnv).mentions).toBeNull();
    expect(
      new AppConfig({ ...developmentEnv, OPENAI_API_KEY: '' }).mentions,
    ).toBeNull();
  });

  it('uses the briefing’s key and input prices and a $5 monthly budget of its own', () => {
    expect(new AppConfig(mentionEnv).mentions).toEqual({
      apiKey: 'sk-test',
      model: 'gpt-6-luna',
      prices: { inputUsdPerMTok: 0.1, cachedInputUsdPerMTok: 0.01 },
      monthlyBudgetUsd: 5,
    });
  });

  it('keeps its budget apart from the briefing’s and follows the briefing’s prices until given its own', () => {
    const config = new AppConfig({
      ...mentionEnv,
      BRIEFING_MONTHLY_BUDGET_USD: '40',
      BRIEFING_INPUT_USD_PER_MTOK: '2',
      MENTION_MONTHLY_BUDGET_USD: '1.5',
      MENTION_CACHED_INPUT_USD_PER_MTOK: '0.5',
    });

    expect(config.budgetDefaults.briefingMonthlyBudgetMicroUsd).toBe(
      40_000_000,
    );
    expect(config.mentions).toMatchObject({
      monthlyBudgetUsd: 1.5,
      prices: { inputUsdPerMTok: 2, cachedInputUsdPerMTok: 0.5 },
    });
  });

  it.each([
    ['MENTION_MONTHLY_BUDGET_USD', 'lots'],
    ['MENTION_INPUT_USD_PER_MTOK', 'cheap'],
    ['MENTION_MODEL', ''],
  ])('refuses %s=%s', (name, value) => {
    expect(() => new AppConfig({ ...mentionEnv, [name]: value })).toThrow();
  });
});
