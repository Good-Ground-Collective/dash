import { z } from 'zod';

const predicateAnswerSchema = z.object({
  type: z.literal('predicate'),
  name: z.string(),
  probability: z.number().min(0).max(1),
});

const scoreAnswerSchema = z.object({
  type: z.literal('score'),
  name: z.string(),
  score: z
    .number()
    .min(0)
    .describe(
      'The probability-weighted average of the level indices, which start at 0, so it can fall between two levels.',
    ),
  probabilities: z
    .array(
      z.object({
        value: z.int().nonnegative(),
        probability: z.number().min(0).max(1),
      }),
    )
    .optional()
    .describe('One entry per level, keyed by the level index.'),
});

const refusalAnswerSchema = z.object({
  type: z.literal('refusal'),
  name: z.string(),
});

const answerSchema = z.discriminatedUnion('type', [
  predicateAnswerSchema,
  scoreAnswerSchema,
  refusalAnswerSchema,
]);

const usageSchema = z.object({
  input_tokens: z
    .int()
    .nonnegative()
    .describe('Includes the cached and cache-write tokens.'),
  output_tokens: z.int().nonnegative(),
  input_tokens_details: z
    .object({ cached_tokens: z.int().nonnegative().default(0) })
    .optional(),
  output_tokens_details: z
    .object({ reasoning_tokens: z.int().nonnegative().default(0) })
    .optional(),
});

/** The body of OpenAI's `POST /v1/decisions`, as far as Dash reads it, with the tokens in camelCase. Answers come in the order the questions were asked. */
export const mentionDecisionResponseSchema = z
  .object({
    model: z.string().min(1),
    answers: z.array(answerSchema),
    usage: usageSchema,
  })
  .transform(({ model, answers, usage }) => ({
    model,
    answers,
    tokens: {
      input: usage.input_tokens,
      cachedInput: usage.input_tokens_details?.cached_tokens ?? 0,
      output: usage.output_tokens,
      reasoning: usage.output_tokens_details?.reasoning_tokens ?? 0,
    },
  }));

export type MentionDecisionResponse = z.output<
  typeof mentionDecisionResponseSchema
>;
