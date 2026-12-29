import { describe, expect, it } from 'vitest';

import { AppConfig } from '#src/platform/definitions/config/app-config.ts';

const developmentEnv = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgres://dash:dash@127.0.0.1:54329/mission_control',
  BETTER_AUTH_SECRET: 'production-secret-that-is-long-enough',
  PROJECTS_TOKEN_SECRET: 'projects-token-secret-that-is-long-enough',
  BETTER_AUTH_URL: 'http://localhost:3000',
};

describe('ReviewPickEnvironment through AppConfig', () => {
  const pickEnv = { ...developmentEnv, OPENAI_API_KEY: 'sk-test' };

  it('is off while the OpenAI key is unset or empty', () => {
    expect(new AppConfig(developmentEnv).reviewPicks).toBeNull();
    expect(
      new AppConfig({ ...developmentEnv, OPENAI_API_KEY: '' }).reviewPicks,
    ).toBeNull();
  });

  it('defaults to a $10 monthly budget of its own, the briefing’s key, model and prices', () => {
    expect(new AppConfig(pickEnv).reviewPicks).toEqual({
      apiKey: 'sk-test',
      model: 'gpt-6-luna',
      prices: {
        inputUsdPerMTok: 0.1,
        cachedInputUsdPerMTok: 0.01,
        outputUsdPerMTok: 0.5,
      },
      monthlyBudgetUsd: 10,
      maxOutputTokens: 1000,
      maxInputBytes: 120000,
    });
  });

  it('keeps its budget apart from the briefing’s and follows the briefing’s model and prices until given its own', () => {
    const config = new AppConfig({
      ...pickEnv,
      BRIEFING_MODEL: 'gpt-briefing',
      BRIEFING_MONTHLY_BUDGET_USD: '40',
      BRIEFING_INPUT_USD_PER_MTOK: '2',
      REVIEW_PICKS_MONTHLY_BUDGET_USD: '12.5',
      REVIEW_PICKS_OUTPUT_USD_PER_MTOK: '3',
    });

    expect(config.budgetDefaults.briefingMonthlyBudgetMicroUsd).toBe(
      40_000_000,
    );
    expect(config.reviewPicks).toMatchObject({
      model: 'gpt-briefing',
      monthlyBudgetUsd: 12.5,
      prices: {
        inputUsdPerMTok: 2,
        cachedInputUsdPerMTok: 0.01,
        outputUsdPerMTok: 3,
      },
    });
  });
});

describe('ReviewPickEnvironment overrides', () => {
  const pickEnv = { ...developmentEnv, OPENAI_API_KEY: 'sk-test' };

  it('reads a custom model and ceilings', () => {
    expect(
      new AppConfig({
        ...pickEnv,
        REVIEW_PICKS_MODEL: 'gpt-tiny',
        REVIEW_PICKS_MAX_OUTPUT_TOKENS: '250',
        REVIEW_PICKS_MAX_INPUT_BYTES: '5000',
      }).reviewPicks,
    ).toMatchObject({
      model: 'gpt-tiny',
      maxOutputTokens: 250,
      maxInputBytes: 5000,
    });
  });

  it.each([
    ['REVIEW_PICKS_MONTHLY_BUDGET_USD', 'lots'],
    ['REVIEW_PICKS_MONTHLY_BUDGET_USD', '-5'],
    ['REVIEW_PICKS_MAX_OUTPUT_TOKENS', '0'],
    ['REVIEW_PICKS_MAX_INPUT_BYTES', '-1'],
    ['REVIEW_PICKS_INPUT_USD_PER_MTOK', 'cheap'],
    ['REVIEW_PICKS_MODEL', ''],
  ])('refuses %s=%s', (name, value) => {
    expect(() => new AppConfig({ ...pickEnv, [name]: value })).toThrow();
  });
});
