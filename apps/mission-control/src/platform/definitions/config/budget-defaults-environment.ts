import type { BriefingVariables } from '#src/platform/definitions/config/briefing-environment.ts';
import type { mentionVariableSchemas } from '#src/platform/definitions/config/mention-environment.ts';
import type { reviewPickVariableSchemas } from '#src/platform/definitions/config/review-pick-environment.ts';
import type { summaryVariableSchemas } from '#src/platform/definitions/config/summary-environment.ts';
import type { z } from 'zod';

const microUsdPerUsd = 1_000_000;

/** The deployment's monthly budgets for paid model calls, in millionths of a US dollar. */
export interface MonthlyBudgetDefaults {
  briefingMonthlyBudgetMicroUsd: number;
  summaryMonthlyBudgetMicroUsd: number;
  mentionMonthlyBudgetMicroUsd: number;
  reviewPickMonthlyBudgetMicroUsd: number;
}

type BudgetVariables = BriefingVariables &
  z.output<z.ZodObject<typeof summaryVariableSchemas>> &
  z.output<z.ZodObject<typeof mentionVariableSchemas>> &
  z.output<z.ZodObject<typeof reviewPickVariableSchemas>>;

/** Reads the monthly budgets from the parsed environment. */
export class BudgetDefaultsEnvironment {
  /** The budgets, which hold whether or not `OPENAI_API_KEY` turns the paid features on. */
  static settings(env: BudgetVariables): MonthlyBudgetDefaults {
    const microUsd = (usd: number) => Math.round(usd * microUsdPerUsd);
    return {
      briefingMonthlyBudgetMicroUsd: microUsd(env.BRIEFING_MONTHLY_BUDGET_USD),
      summaryMonthlyBudgetMicroUsd: microUsd(env.SUMMARY_MONTHLY_BUDGET_USD),
      mentionMonthlyBudgetMicroUsd: microUsd(env.MENTION_MONTHLY_BUDGET_USD),
      reviewPickMonthlyBudgetMicroUsd: microUsd(
        env.REVIEW_PICKS_MONTHLY_BUDGET_USD,
      ),
    };
  }
}
