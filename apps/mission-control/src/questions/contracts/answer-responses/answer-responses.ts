import { z } from 'zod';

import { questionClosedStateSchema } from '#src/questions/contracts/question-closed-state.ts';

/** The body of a 409 for a question that is no longer open. */
export const questionClosedResponseSchema = z.object({
  statusCode: z.literal(409),
  code: z.literal('QUESTION_CLOSED'),
  error: z.string(),
  message: z.string(),
  closed: questionClosedStateSchema,
});

/** The body of a 409 that refuses an answer while the question stays as it is. */
export const answerRefusedResponseSchema = z.object({
  statusCode: z.literal(409),
  code: z.string(),
  error: z.string(),
  message: z.string(),
});

/** The body of a 403: `PERMISSION_ASK_NOT_YOURS` for a permission ask the person may not answer, or the refusal of a write from another origin. */
export const answerForbiddenResponseSchema = z.object({
  statusCode: z.literal(403),
  code: z.string(),
  error: z.string(),
  message: z.string(),
});
