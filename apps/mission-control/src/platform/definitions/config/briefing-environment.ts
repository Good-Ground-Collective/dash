import { z } from 'zod';

import { usdSchema } from '#src/platform/definitions/config/usd-schema.ts';

export interface BriefingPrices {
  inputUsdPerMTok: number;
  cachedInputUsdPerMTok: number;
  outputUsdPerMTok: number;
}

export interface BriefingSettings {
  apiKey: string;
  model: string;
  prices: BriefingPrices;
  monthlyBudgetUsd: number;
  maxOutputTokens: number;
}

/** The variables of the environment schema that set up the AI briefing, besides the `OPENAI_API_KEY` that turns it on. */
export const briefingVariableSchemas = {
  BRIEFING_MODEL: z
    .string()
    .min(1)
    .default('gpt-6-luna')
    .describe(
      "The OpenAI model. gpt-6-luna is OpenAI's most efficient model for high-volume tasks, checked 2026-11-27.",
    ),
  BRIEFING_INPUT_USD_PER_MTOK: usdSchema
    .default(0.1)
    .describe(
      'USD per million input tokens. OpenAI has no pricing API, so this is the Standard tier, short context (up to 272K input) estimate from its pricing page, checked 2026-11-27.',
    ),
  BRIEFING_CACHED_INPUT_USD_PER_MTOK: usdSchema
    .default(0.01)
    .describe(
      'USD per million cached input tokens, Standard tier, short context, from the pricing page checked 2026-11-27.',
    ),
  BRIEFING_OUTPUT_USD_PER_MTOK: usdSchema
    .default(0.5)
    .describe(
      'USD per million output tokens, Standard tier, short context, from the pricing page checked 2026-11-27.',
    ),
  BRIEFING_MONTHLY_BUDGET_USD: usdSchema
    .default(100)
    .describe("The briefing's monthly spend budget in USD."),
  BRIEFING_MAX_OUTPUT_TOKENS: z
    .string()
    .regex(/^\d+$/u, 'Expected a positive whole number')
    .transform(Number)
    .pipe(z.number().int().positive())
    .default(4000)
    .describe(
      'The per-run ceiling, sent as max_output_tokens. It includes reasoning tokens.',
    ),
};

export type BriefingVariables = z.output<
  z.ZodObject<typeof briefingVariableSchemas>
>;

/** Reads the briefing settings from the parsed environment. */
export class BriefingEnvironment {
  /** The settings, or null while `apiKey` is unset and the briefing is off. */
  static settings(props: {
    env: BriefingVariables;
    apiKey: string | undefined;
  }): BriefingSettings | null {
    const { env, apiKey } = props;
    if (apiKey === undefined) {
      return null;
    }
    return {
      apiKey,
      model: env.BRIEFING_MODEL,
      prices: {
        inputUsdPerMTok: env.BRIEFING_INPUT_USD_PER_MTOK,
        cachedInputUsdPerMTok: env.BRIEFING_CACHED_INPUT_USD_PER_MTOK,
        outputUsdPerMTok: env.BRIEFING_OUTPUT_USD_PER_MTOK,
      },
      monthlyBudgetUsd: env.BRIEFING_MONTHLY_BUDGET_USD,
      maxOutputTokens: env.BRIEFING_MAX_OUTPUT_TOKENS,
    };
  }
}
