import OpenAI from 'openai';
import { z } from 'zod';

export const openAiBriefingWriterPropsSchema = z.object({
  client: z.custom<OpenAI>((value) => value instanceof OpenAI),
  settings: z.object({
    maxOutputTokens: z.int().positive(),
  }),
});

export type OpenAiBriefingWriterProps = z.input<
  typeof openAiBriefingWriterPropsSchema
>;
