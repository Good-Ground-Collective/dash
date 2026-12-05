import { z } from 'zod';

/** What a person sends to answer a question: one entry per question, in order. Dash copies the question text from what was asked. */
export const questionAnswerRequestSchema = z.object({
  answers: z
    .array(
      z.object({
        selected: z
          .array(z.string().min(1).max(200))
          .max(4)
          .describe('The labels chosen, each one the question offered.'),
        other: z
          .string()
          .min(1)
          .max(4000)
          .optional()
          .describe('Free text typed instead of, or beside, the labels.'),
      }),
    )
    .max(4),
});

export type QuestionAnswerRequest = z.infer<typeof questionAnswerRequestSchema>;
