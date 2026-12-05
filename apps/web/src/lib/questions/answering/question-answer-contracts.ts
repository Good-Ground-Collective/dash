import { z } from 'zod';

export const questionAnswerEntrySchema = z.object({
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
});

/** What a person sends to answer a question: its id and one entry per question, in order. */
export const questionAnswerRequestSchema = z.object({
  questionId: z.uuid(),
  answers: z.array(questionAnswerEntrySchema).max(4),
});

/** How a question that is no longer open ended, as Mission Control tells it in a 409 and in `question.closed`. */
export const questionClosedStateSchema = z.object({
  outcome: z
    .enum(['answered', 'withdrawn', 'cancelled'])
    .describe(
      '`answered` by a person, `withdrawn` by the agent, `cancelled` when the session ended.',
    ),
  answeredIn: z
    .enum(['dash', 'terminal'])
    .nullable()
    .describe('Where it was answered. `null` when it was answered nowhere.'),
  answers: z
    .array(
      questionAnswerEntrySchema.extend({
        question: z.string().describe('The question text this entry answers.'),
      }),
    )
    .optional()
    .describe('The winning answers, present when they are known.'),
});

/** The body of a 409 for a question that is no longer open. */
export const questionClosedResponseSchema = z.object({
  closed: questionClosedStateSchema,
});

/** The `question.closed` event: the closed state of one question and where it was asked. */
export const questionClosedEventSchema = questionClosedStateSchema.extend({
  questionId: z.uuid(),
  sessionId: z.string(),
  needsYouItemId: z.uuid().nullable(),
  reason: z
    .enum(['away-off', 'agent'])
    .nullable()
    .describe(
      '`away-off` when "I’m away" was switched off, so the question went back to the terminal.',
    ),
});

/** What Mission Control answers an accepted answer with: enough to know it was taken. */
export const questionAnswerAcceptedSchema = z.object({
  payload: z.object({ questionId: z.uuid() }),
});

export type QuestionAnswerEntry = z.infer<typeof questionAnswerEntrySchema>;
export type QuestionAnswerRequest = z.infer<typeof questionAnswerRequestSchema>;
export type QuestionClosedState = z.infer<typeof questionClosedStateSchema>;
export type QuestionClosedEvent = z.infer<typeof questionClosedEventSchema>;
