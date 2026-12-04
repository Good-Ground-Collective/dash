import OpenAI from 'openai';
import { z } from 'zod';

import { openAiPricesSchema } from '#src/spend/contracts/openai-spend.ts';

export const openAiReviewPickerPropsSchema = z.object({
  client: z.custom<OpenAI>((value) => value instanceof OpenAI),
  settings: z.object({
    model: z.string().min(1),
    prices: openAiPricesSchema,
    maxOutputTokens: z.int().positive(),
    maxInputBytes: z.int().positive(),
  }),
});

export type OpenAiReviewPickerProps = z.input<
  typeof openAiReviewPickerPropsSchema
>;
