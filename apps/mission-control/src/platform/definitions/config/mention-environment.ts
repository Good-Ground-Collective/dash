import { z } from 'zod';

import type { BriefingVariables } from '#src/platform/definitions/config/briefing-environment.ts';
import { usdSchema } from '#src/platform/definitions/number-schemas/usd-schema.ts';

export interface MentionPrices {
  inputUsdPerMTok: number;
  cachedInputUsdPerMTok: number;
}

export interface MentionSettings {
  apiKey: string;
  model: string;
  prices: MentionPrices;
  monthlyBudgetUsd: number;
}

/** The variables of the environment schema that set up the mention classifier. It shares `OPENAI_API_KEY` with the briefing. */
export const mentionVariableSchemas = {
  MENTION_MODEL: z
    .string()
    .min(1)
    .default('gpt-6-luna')
    .describe(
      'The OpenAI model that judges mentions through the Decisions API, which supports gpt-6-luna only, checked 2026-12-01.',
    ),
  MENTION_INPUT_USD_PER_MTOK: usdSchema
    .optional()
    .describe(
      'USD per million input tokens for the Decisions API, which charges no output. Unset, it is the briefing’s `BRIEFING_INPUT_USD_PER_MTOK`.',
    ),
  MENTION_CACHED_INPUT_USD_PER_MTOK: usdSchema
    .optional()
    .describe(
      'USD per million cached input tokens. Unset, it is the briefing’s `BRIEFING_CACHED_INPUT_USD_PER_MTOK`.',
    ),
  MENTION_MONTHLY_BUDGET_USD: usdSchema
    .default(5)
    .describe(
      'The monthly spend budget for judging mentions in USD, apart from the briefing’s. Once it is used up, mentions are shown unjudged until the next month.',
    ),
};

type MentionVariables = z.output<z.ZodObject<typeof mentionVariableSchemas>> &
  BriefingVariables;

/** Reads the mention classifier settings from the parsed environment. */
export class MentionEnvironment {
  /** The settings, or null while `apiKey` is unset and no mention is judged. */
  static settings(props: {
    env: MentionVariables;
    apiKey: string | undefined;
  }): MentionSettings | null {
    const { env, apiKey } = props;
    if (apiKey === undefined) {
      return null;
    }
    return {
      apiKey,
      model: env.MENTION_MODEL,
      prices: {
        inputUsdPerMTok:
          env.MENTION_INPUT_USD_PER_MTOK ?? env.BRIEFING_INPUT_USD_PER_MTOK,
        cachedInputUsdPerMTok:
          env.MENTION_CACHED_INPUT_USD_PER_MTOK ??
          env.BRIEFING_CACHED_INPUT_USD_PER_MTOK,
      },
      monthlyBudgetUsd: env.MENTION_MONTHLY_BUDGET_USD,
    };
  }
}
