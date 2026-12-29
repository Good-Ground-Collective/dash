import { z } from 'zod';

import { usdSchema } from '#src/platform/definitions/number-schemas/usd-schema.ts';
import { wholeNumberSchema } from '#src/platform/definitions/number-schemas/whole-number-schema.ts';

export interface BriefingPrices {
  inputUsdPerMTok: number;
  cachedInputUsdPerMTok: number;
  outputUsdPerMTok: number;
}

/** A model the briefing can be written with, and what it charges. */
export interface BriefingModel {
  model: string;
  prices: BriefingPrices;
}

/** Every model a workspace may pick, the default first. */
export type BriefingModels = [BriefingModel, ...BriefingModel[]];

export interface BriefingSettings extends BriefingModel {
  apiKey: string;
  models: BriefingModels;
  maxOutputTokens: number;
}

const extraBriefingModelSchema = z
  .strictObject({
    model: z.string().min(1),
    inputUsdPerMTok: z.number().nonnegative(),
    cachedInputUsdPerMTok: z.number().nonnegative(),
    outputUsdPerMTok: z.number().nonnegative(),
  })
  .transform(({ model, ...prices }): BriefingModel => ({ model, prices }));

const extraBriefingModelsSchema = z
  .string()
  .transform((text, context) => {
    try {
      return JSON.parse(text);
    } catch {
      context.addIssue({ code: 'custom', message: 'Expected a JSON array' });
      return z.NEVER;
    }
  })
  .pipe(z.array(extraBriefingModelSchema));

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
  BRIEFING_EXTRA_MODELS: z
    .preprocess(
      (value) => (value === '' ? undefined : value),
      extraBriefingModelsSchema.optional(),
    )
    .describe(
      'More models a workspace may pick for its briefing, as a JSON array of {"model","inputUsdPerMTok","cachedInputUsdPerMTok","outputUsdPerMTok"}. BRIEFING_MODEL is always offered and is not repeated here.',
    ),
  BRIEFING_MONTHLY_BUDGET_USD: usdSchema
    .default(100)
    .describe(
      "Each workspace's default monthly briefing budget in USD, unless the workspace sets its own.",
    ),
  BRIEFING_MAX_OUTPUT_TOKENS: wholeNumberSchema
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
  /** Refuses a model named twice, since its runs could not be told which prices to charge. */
  static report(props: {
    env: BriefingVariables;
    context: z.RefinementCtx;
  }): void {
    const { env, context } = props;
    const named = new Set([env.BRIEFING_MODEL]);
    for (const [index, { model }] of (
      env.BRIEFING_EXTRA_MODELS ?? []
    ).entries()) {
      if (named.has(model)) {
        context.addIssue({
          code: 'custom',
          message: `Expected a model not already offered, got ${model} again`,
          path: ['BRIEFING_EXTRA_MODELS', index, 'model'],
        });
      }
      named.add(model);
    }
  }

  /** The models a workspace may pick, which holds whether or not the briefing is on. */
  static models(env: BriefingVariables): BriefingModels {
    return [
      {
        model: env.BRIEFING_MODEL,
        prices: {
          inputUsdPerMTok: env.BRIEFING_INPUT_USD_PER_MTOK,
          cachedInputUsdPerMTok: env.BRIEFING_CACHED_INPUT_USD_PER_MTOK,
          outputUsdPerMTok: env.BRIEFING_OUTPUT_USD_PER_MTOK,
        },
      },
      ...(env.BRIEFING_EXTRA_MODELS ?? []),
    ];
  }

  /** The settings, or null while `apiKey` is unset and the briefing is off. */
  static settings(props: {
    env: BriefingVariables;
    apiKey: string | undefined;
  }): BriefingSettings | null {
    const { env, apiKey } = props;
    if (apiKey === undefined) {
      return null;
    }
    const models = BriefingEnvironment.models(env);
    return {
      apiKey,
      ...models[0],
      models,
      maxOutputTokens: env.BRIEFING_MAX_OUTPUT_TOKENS,
    };
  }
}
