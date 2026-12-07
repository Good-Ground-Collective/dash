import { agentAnswer } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import { agentQuestionOutcomes } from '#src/questions/definitions/agent-question-status/agent-question-status.ts';
import { agentQuestionAnsweredInSchema } from '#src/questions/definitions/agent-question-answered-in/agent-question-answered-in.ts';

/** How a question that is no longer open ended. */
export const questionClosedStateSchema = agentAnswer.payload
  .pick({ answers: true })
  .partial({ answers: true })
  .extend({
    outcome: z.enum(agentQuestionOutcomes),
    answeredIn: agentQuestionAnsweredInSchema
      .nullable()
      .describe(
        '`null` when Dash cancelled the question, which was answered nowhere.',
      ),
  })
  .describe(
    'The `answers` are the winning answers, present when the question was answered and they are known.',
  );

export type QuestionClosedState = z.infer<typeof questionClosedStateSchema>;
