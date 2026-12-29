import { describe, expect, it } from 'vitest';

import { AppConfig } from '#src/platform/definitions/config/app-config.ts';

const developmentEnv = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgres://dash:dash@127.0.0.1:54329/mission_control',
  BETTER_AUTH_SECRET: 'production-secret-that-is-long-enough',
  PROJECTS_TOKEN_SECRET: 'projects-token-secret-that-is-long-enough',
  BETTER_AUTH_URL: 'http://localhost:3000',
};

describe('SummaryEnvironment through AppConfig', () => {
  const summaryEnv = { ...developmentEnv, OPENAI_API_KEY: 'sk-test' };

  it('is off while the OpenAI key is unset or empty', () => {
    expect(new AppConfig(developmentEnv).summaries).toBeNull();
    expect(
      new AppConfig({ ...developmentEnv, OPENAI_API_KEY: '' }).summaries,
    ).toBeNull();
  });

  it('defaults to a $5 monthly budget of its own, the briefing’s key and prices', () => {
    expect(new AppConfig(summaryEnv).summaries).toEqual({
      apiKey: 'sk-test',
      model: 'gpt-6-luna',
      prices: {
        inputUsdPerMTok: 0.1,
        cachedInputUsdPerMTok: 0.01,
        outputUsdPerMTok: 0.5,
      },
      monthlyBudgetUsd: 5,
      maxOutputTokens: 400,
    });
  });

  it('keeps its budget apart from the briefing’s and follows the briefing’s prices until given its own', () => {
    const config = new AppConfig({
      ...summaryEnv,
      BRIEFING_MONTHLY_BUDGET_USD: '40',
      BRIEFING_INPUT_USD_PER_MTOK: '2',
      SUMMARY_MONTHLY_BUDGET_USD: '12.5',
      SUMMARY_OUTPUT_USD_PER_MTOK: '3',
    });

    expect(config.budgetDefaults.briefingMonthlyBudgetMicroUsd).toBe(
      40_000_000,
    );
    expect(config.summaries).toMatchObject({
      monthlyBudgetUsd: 12.5,
      prices: {
        inputUsdPerMTok: 2,
        cachedInputUsdPerMTok: 0.01,
        outputUsdPerMTok: 3,
      },
    });
  });

  it('reads a custom model and output ceiling', () => {
    expect(
      new AppConfig({
        ...summaryEnv,
        SUMMARY_MODEL: 'gpt-tiny',
        SUMMARY_MAX_OUTPUT_TOKENS: '250',
      }).summaries,
    ).toMatchObject({ model: 'gpt-tiny', maxOutputTokens: 250 });
  });

  it.each([
    ['SUMMARY_MONTHLY_BUDGET_USD', 'lots'],
    ['SUMMARY_MONTHLY_BUDGET_USD', '-5'],
    ['SUMMARY_MAX_OUTPUT_TOKENS', '0'],
    ['SUMMARY_INPUT_USD_PER_MTOK', 'cheap'],
    ['SUMMARY_MODEL', ''],
  ])('refuses %s=%s', (name, value) => {
    expect(() => new AppConfig({ ...summaryEnv, [name]: value })).toThrow();
  });
});
