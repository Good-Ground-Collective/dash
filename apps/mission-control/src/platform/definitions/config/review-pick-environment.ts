import { z } from 'zod';

import type { BriefingVariables } from '#src/platform/definitions/config/briefing-environment.ts';
import { usdSchema } from '#src/platform/definitions/config/usd-schema.ts';
import type { OpenAiPrices } from '#src/spend/contracts/openai-spend.ts';

export interface ReviewPickSettings {
  apiKey: string;
  model: string;
  prices: OpenAiPrices;
  monthlyBudgetUsd: number;
  maxOutputTokens: number;
  maxInputBytes: number;
}

const wholeNumberSchema = z
  .string()
  .regex(/^\d+$/u, 'Expected a positive whole number')
  .transform(Number)
  .pipe(z.number().int().positive());

/** The variables of the environment schema that set up Read these lines. They share `OPENAI_API_KEY` with the briefing. */
export const reviewPickVariableSchemas = {
  REVIEW_PICKS_MODEL: z
    .string()
    .min(1)
    .optional()
    .describe(
      'The OpenAI model that picks the lines of a pull request worth reading. Unset, it is the briefing’s `BRIEFING_MODEL`.',
    ),
  REVIEW_PICKS_INPUT_USD_PER_MTOK: usdSchema
    .optional()
    .describe(
      'USD per million input tokens for the picking model. Unset, it is the briefing’s `BRIEFING_INPUT_USD_PER_MTOK`.',
    ),
  REVIEW_PICKS_CACHED_INPUT_USD_PER_MTOK: usdSchema
    .optional()
    .describe(
      'USD per million cached input tokens for the picking model. Unset, it is the briefing’s `BRIEFING_CACHED_INPUT_USD_PER_MTOK`.',
    ),
  REVIEW_PICKS_OUTPUT_USD_PER_MTOK: usdSchema
    .optional()
    .describe(
      'USD per million output tokens for the picking model. Unset, it is the briefing’s `BRIEFING_OUTPUT_USD_PER_MTOK`.',
    ),
  REVIEW_PICKS_MONTHLY_BUDGET_USD: usdSchema
    .default(10)
    .describe(
      'The monthly spend budget for picking lines in USD, apart from the briefing’s. Once it is used up, no more lines are picked until the next month.',
    ),
  REVIEW_PICKS_MAX_OUTPUT_TOKENS: wholeNumberSchema
    .default(1000)
    .describe(
      'The per-pick ceiling, sent as max_output_tokens. It includes reasoning tokens.',
    ),
  REVIEW_PICKS_MAX_INPUT_BYTES: wholeNumberSchema
    .default(120000)
    .describe('The most bytes of a pull request’s diff sent to the model.'),
};

type ReviewPickVariables = z.output<
  z.ZodObject<typeof reviewPickVariableSchemas>
> &
  BriefingVariables;

/** Reads the Read these lines settings from the parsed environment. */
export class ReviewPickEnvironment {
  /** The settings, or null while `apiKey` is unset and picking is off. Variables the review picks leave unset follow the briefing's. */
  static settings(props: {
    env: ReviewPickVariables;
    apiKey: string | undefined;
  }): ReviewPickSettings | null {
    const { env, apiKey } = props;
    if (apiKey === undefined) {
      return null;
    }
    return {
      apiKey,
      model: env.REVIEW_PICKS_MODEL ?? env.BRIEFING_MODEL,
      prices: {
        inputUsdPerMTok:
          env.REVIEW_PICKS_INPUT_USD_PER_MTOK ??
          env.BRIEFING_INPUT_USD_PER_MTOK,
        cachedInputUsdPerMTok:
          env.REVIEW_PICKS_CACHED_INPUT_USD_PER_MTOK ??
          env.BRIEFING_CACHED_INPUT_USD_PER_MTOK,
        outputUsdPerMTok:
          env.REVIEW_PICKS_OUTPUT_USD_PER_MTOK ??
          env.BRIEFING_OUTPUT_USD_PER_MTOK,
      },
      monthlyBudgetUsd: env.REVIEW_PICKS_MONTHLY_BUDGET_USD,
      maxOutputTokens: env.REVIEW_PICKS_MAX_OUTPUT_TOKENS,
      maxInputBytes: env.REVIEW_PICKS_MAX_INPUT_BYTES,
    };
  }
}
