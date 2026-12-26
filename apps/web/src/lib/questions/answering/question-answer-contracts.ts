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

/** The decision a person gives a permission ask. It never grants more than the one run. */
export const questionDecisionSchema = z.object({
  behavior: z
    .enum(['allow', 'deny'])
    .describe('`allow` runs the tool once. `deny` refuses it.'),
  note: z
    .string()
    .min(1)
    .max(4000)
    .optional()
    .describe('Why it was denied, passed to the agent. Never sent with allow.'),
});

/** What a person sends to answer a question: its id and one entry per question, in order, with a decision for a permission ask. */
export const questionAnswerRequestSchema = z.object({
  questionId: z.uuid(),
  answers: z.array(questionAnswerEntrySchema).max(4),
  decision: questionDecisionSchema.optional(),
});

/** Shared by the 409 closed body, `question.closed` and the closed-question read, so all three name an ending the same way. */
export const questionOutcomeSchema = z
  .enum(['answered', 'withdrawn', 'cancelled'])
  .describe(
    '`answered` by a person, `withdrawn` by the agent, `cancelled` when the session ended.',
  );

/** Where a question stands, as the closed-question read and the chat's questions both name it. */
export const questionStatusSchema = z.enum([
  'open',
  'answered',
  'delivered',
  'withdrawn',
  'cancelled',
]);

/** Shared with the closed-question read; `null` covers endings no person answered, such as withdrawn or cancelled. */
export const questionAnsweredInSchema = z
  .enum(['dash', 'terminal'])
  .nullable()
  .describe('Where it was answered. `null` when it was answered nowhere.');

/** Shared with the closed-question read; each entry carries its question text so a closed view can show it without the original ask. */
export const questionWinningAnswersSchema = z
  .array(
    questionAnswerEntrySchema.extend({
      question: z.string().describe('The question text this entry answers.'),
    }),
  )
  .optional()
  .describe('The winning answers, present when they are known.');

/** How a question that is no longer open ended, as Mission Control tells it in a 409 and in `question.closed`. */
export const questionClosedStateSchema = z.object({
  outcome: questionOutcomeSchema,
  answeredIn: questionAnsweredInSchema,
  answers: questionWinningAnswersSchema,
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
export type QuestionDecision = z.infer<typeof questionDecisionSchema>;
export type QuestionAnswerRequest = z.infer<typeof questionAnswerRequestSchema>;
export type QuestionClosedState = z.infer<typeof questionClosedStateSchema>;
export type QuestionClosedEvent = z.infer<typeof questionClosedEventSchema>;
