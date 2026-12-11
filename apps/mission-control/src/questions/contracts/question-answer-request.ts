import { agentAnswer } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

/** What a person sends to answer a question: its id and one entry per question, in order. Dash copies the question text from what was asked. A permission ask is answered with `decision` instead, and Dash fills the entries. */
export const questionAnswerRequestSchema = agentAnswer.payload
  .pick({ decision: true })
  .extend({
    questionId: z
      .uuid()
      .describe(
        'The question the person saw, so a later question is never answered by mistake.',
      ),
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
      .max(4)
      .default([])
      .describe(
        'One entry per question. Ignored for a permission ask, whose answer Dash builds from `decision`.',
      ),
  })
  .refine(
    ({ decision }) =>
      decision?.behavior !== 'allow' || decision.note === undefined,
    {
      path: ['decision', 'note'],
      message: 'A note can only go with Deny.',
    },
  );

export type QuestionAnswerRequest = z.infer<typeof questionAnswerRequestSchema>;
