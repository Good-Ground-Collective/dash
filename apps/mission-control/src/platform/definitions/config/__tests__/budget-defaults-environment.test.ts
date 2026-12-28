import { describe, expect, it } from 'vitest';

import { AppConfig } from '#src/platform/definitions/config/app-config.ts';

const environment = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgres://dash:dash@127.0.0.1:5432/mission_control',
  BETTER_AUTH_SECRET: 'a-secret-that-is-long-enough-for-tests',
  BETTER_AUTH_URL: 'http://localhost:3000',
};

describe('the monthly budget defaults', () => {
  it('hold the variables’ defaults in micro-USD while OPENAI_API_KEY is unset', () => {
    const config = new AppConfig(environment);

    expect(config.briefing).toBeNull();
    expect(config.budgetDefaults).toEqual({
      briefingMonthlyBudgetMicroUsd: 100_000_000,
      summaryMonthlyBudgetMicroUsd: 5_000_000,
      mentionMonthlyBudgetMicroUsd: 5_000_000,
      reviewPickMonthlyBudgetMicroUsd: 10_000_000,
    });
  });

  it('follow each budget variable, rounded to a whole micro-USD', () => {
    const config = new AppConfig({
      ...environment,
      BRIEFING_MONTHLY_BUDGET_USD: '1.5',
      SUMMARY_MONTHLY_BUDGET_USD: '0.29',
      MENTION_MONTHLY_BUDGET_USD: '0',
      REVIEW_PICKS_MONTHLY_BUDGET_USD: '2.0000004',
    });

    expect(config.budgetDefaults).toEqual({
      briefingMonthlyBudgetMicroUsd: 1_500_000,
      summaryMonthlyBudgetMicroUsd: 290_000,
      mentionMonthlyBudgetMicroUsd: 0,
      reviewPickMonthlyBudgetMicroUsd: 2_000_000,
    });
  });
});
