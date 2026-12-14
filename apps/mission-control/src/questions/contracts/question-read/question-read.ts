import { agentAnswer } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import { agentQuestionAnsweredInSchema } from '#src/questions/definitions/agent-question-answered-in/agent-question-answered-in.ts';
import {
  agentQuestionOutcomes,
  agentQuestionStatusSchema,
} from '#src/questions/definitions/agent-question-status/agent-question-status.ts';

const timestampSchema = z.iso.datetime({ offset: true });

/** One question as its owner reads it, whatever state it is in: where it stands, how it ended and when. */
export const questionReadSchema = agentAnswer.payload
  .pick({ answers: true })
  .partial({ answers: true })
  .extend({
    status: agentQuestionStatusSchema.describe(
      'Where the question stands. `open` while it still waits for an answer.',
    ),
    outcome: z
      .enum(agentQuestionOutcomes)
      .nullable()
      .describe(
        'How it ended: `delivered` reads as `answered`. `null` while the question is open.',
      ),
    answeredIn: agentQuestionAnsweredInSchema
      .nullable()
      .describe('Where it was answered. `null` when it was answered nowhere.'),
    answeredAt: timestampSchema
      .nullable()
      .describe('When a person answered it. `null` when no person did.'),
    closedAt: timestampSchema
      .nullable()
      .describe('When it stopped waiting. `null` while it is open.'),
  })
  .describe(
    'The `answers` are the winning answers, present when the question was answered and they are known.',
  );

export type QuestionRead = z.infer<typeof questionReadSchema>;
