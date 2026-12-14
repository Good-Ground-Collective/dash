import { z } from 'zod';
import { questionAnswerEntrySchema } from '#lib/questions/answering/question-answer-contracts.ts';

/** One of the signed-in person's questions in any state, as Mission Control tells it from `GET /api/needs-you/:id/question`. */
export const questionReadSchema = z.object({
  status: z
    .enum(['open', 'answered', 'delivered', 'withdrawn', 'cancelled'])
    .describe(
      'Where the question stands. `open` while it still waits for an answer.',
    ),
  outcome: z
    .enum(['answered', 'withdrawn', 'cancelled'])
    .nullable()
    .describe('How it ended. `null` while the question is open.'),
  answeredIn: z
    .enum(['dash', 'terminal'])
    .nullable()
    .describe('Where it was answered. `null` when it was answered nowhere.'),
  answeredAt: z.iso
    .datetime({ offset: true })
    .nullable()
    .describe('When a person answered it. `null` when no person did.'),
  closedAt: z.iso
    .datetime({ offset: true })
    .nullable()
    .describe('When it stopped waiting. `null` while it is open.'),
  answers: z
    .array(
      questionAnswerEntrySchema.extend({
        question: z.string().describe('The question text this entry answers.'),
      }),
    )
    .optional()
    .describe('The winning answers, present when they are known.'),
});

export type QuestionRead = z.infer<typeof questionReadSchema>;
