import { z } from 'zod';

import type { BriefingVariables } from '#src/platform/definitions/config/briefing-environment.ts';
import { usdSchema } from '#src/platform/definitions/config/usd-schema.ts';

export interface SummaryPrices {
  inputUsdPerMTok: number;
  cachedInputUsdPerMTok: number;
  outputUsdPerMTok: number;
}

export interface SummarySettings {
  apiKey: string;
  model: string;
  prices: SummaryPrices;
  monthlyBudgetUsd: number;
  maxOutputTokens: number;
}

/** The variables of the environment schema that set up agent session summaries. They share `OPENAI_API_KEY` with the briefing. */
export const summaryVariableSchemas = {
  SUMMARY_MODEL: z
    .string()
    .min(1)
    .default('gpt-6-luna')
    .describe(
      'The OpenAI model that writes session summaries. A small, cheap one: each summary is a single line.',
    ),
  SUMMARY_INPUT_USD_PER_MTOK: usdSchema
    .optional()
    .describe(
      'USD per million input tokens for the summary model. Unset, it is the briefing’s `BRIEFING_INPUT_USD_PER_MTOK`.',
    ),
  SUMMARY_CACHED_INPUT_USD_PER_MTOK: usdSchema
    .optional()
    .describe(
      'USD per million cached input tokens for the summary model. Unset, it is the briefing’s `BRIEFING_CACHED_INPUT_USD_PER_MTOK`.',
    ),
  SUMMARY_OUTPUT_USD_PER_MTOK: usdSchema
    .optional()
    .describe(
      'USD per million output tokens for the summary model. Unset, it is the briefing’s `BRIEFING_OUTPUT_USD_PER_MTOK`.',
    ),
  SUMMARY_MONTHLY_BUDGET_USD: usdSchema
    .default(5)
    .describe(
      'The monthly spend budget for session summaries in USD, apart from the briefing’s. Once it is used up, sessions show the agent’s own words until the next month.',
    ),
  SUMMARY_MAX_OUTPUT_TOKENS: z
    .string()
    .regex(/^\d+$/u, 'Expected a positive whole number')
    .transform(Number)
    .pipe(z.number().int().positive())
    .default(400)
    .describe(
      'The per-summary ceiling, sent as max_output_tokens. It includes reasoning tokens.',
    ),
};

type SummaryVariables = z.output<z.ZodObject<typeof summaryVariableSchemas>> &
  BriefingVariables;

/** Reads the summary settings from the parsed environment. */
export class SummaryEnvironment {
  /** The settings, or null while `apiKey` is unset and summaries are off. Prices the summary variables leave unset follow the briefing's. */
  static settings(props: {
    env: SummaryVariables;
    apiKey: string | undefined;
  }): SummarySettings | null {
    const { env, apiKey } = props;
    if (apiKey === undefined) {
      return null;
    }
    return {
      apiKey,
      model: env.SUMMARY_MODEL,
      prices: {
        inputUsdPerMTok:
          env.SUMMARY_INPUT_USD_PER_MTOK ?? env.BRIEFING_INPUT_USD_PER_MTOK,
        cachedInputUsdPerMTok:
          env.SUMMARY_CACHED_INPUT_USD_PER_MTOK ??
          env.BRIEFING_CACHED_INPUT_USD_PER_MTOK,
        outputUsdPerMTok:
          env.SUMMARY_OUTPUT_USD_PER_MTOK ?? env.BRIEFING_OUTPUT_USD_PER_MTOK,
      },
      monthlyBudgetUsd: env.SUMMARY_MONTHLY_BUDGET_USD,
      maxOutputTokens: env.SUMMARY_MAX_OUTPUT_TOKENS,
    };
  }
}
