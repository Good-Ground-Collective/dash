import { z } from 'zod';

export const openAiTokensSchema = z.object({
  input: z.int().nonnegative(),
  cachedInput: z.int().nonnegative(),
  output: z.int().nonnegative(),
  reasoning: z
    .int()
    .nonnegative()
    .describe('Already part of `output`; never add it again.'),
});

export const openAiPricesSchema = z.object({
  inputUsdPerMTok: z.number().nonnegative(),
  cachedInputUsdPerMTok: z.number().nonnegative(),
  outputUsdPerMTok: z.number().nonnegative(),
});

export type OpenAiTokens = z.infer<typeof openAiTokensSchema>;
export type OpenAiPrices = z.infer<typeof openAiPricesSchema>;
