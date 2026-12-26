import { z } from 'zod';
import { personNameSchema } from '#lib/api/people/person-name-contracts.ts';
import {
  questionAnsweredInSchema,
  questionOutcomeSchema,
  questionWinningAnswersSchema,
} from '#lib/questions/answering/question-answer-contracts.ts';

/** One of the workspace's questions in any state, as Mission Control tells it from `GET /api/needs-you/:id/question`. */
export const questionReadSchema = z.object({
  status: z
    .enum(['open', 'answered', 'delivered', 'withdrawn', 'cancelled'])
    .describe(
      'Where the question stands. `open` while it still waits for an answer.',
    ),
  outcome: questionOutcomeSchema
    .nullable()
    .describe('How it ended. `null` while the question is open.'),
  answeredIn: questionAnsweredInSchema,
  answeredAt: z.iso
    .datetime({ offset: true })
    .nullable()
    .describe('When a person answered it. `null` when no person did.'),
  closedAt: z.iso
    .datetime({ offset: true })
    .nullable()
    .describe('When it stopped waiting. `null` while it is open.'),
  answers: questionWinningAnswersSchema,
  answeredBy: personNameSchema.describe(
    'Who answered it in Dash. `null` when nobody did, or their account is gone.',
  ),
});

export type QuestionRead = z.infer<typeof questionReadSchema>;
