import OpenAI from 'openai';
import { z } from 'zod';

import { briefingPricesSchema } from '#src/briefing/contracts/briefing-written.ts';
import { mentionClassificationLimits } from '#src/mentions/definitions/mention-classification-limits/mention-classification-limits.ts';

export const openAiMentionClassifierPropsSchema = z.object({
  client: z.custom<OpenAI>((value) => value instanceof OpenAI),
  timeoutMilliseconds: z
    .int()
    .positive()
    .default(mentionClassificationLimits.requestTimeoutMilliseconds),
  settings: z.object({
    model: z.string().min(1),
    prices: briefingPricesSchema.pick({
      inputUsdPerMTok: true,
      cachedInputUsdPerMTok: true,
    }),
  }),
});

export type OpenAiMentionClassifierProps = z.input<
  typeof openAiMentionClassifierPropsSchema
>;
