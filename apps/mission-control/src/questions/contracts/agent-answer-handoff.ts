import { agentAnswer } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import { agentQuestionClaimLimit } from '#src/questions/repositories/agent-questions/agent-question-repository.ts';

export const agentAnswersSchema = z.object({
  answers: z
    .array(agentAnswer.schema)
    .max(agentQuestionClaimLimit)
    .describe(
      'The `agent.answer` envelopes of this key’s questions a person answered in Dash and the forwarder has not acknowledged, oldest answer first. The same answers come back until they are acknowledged.',
    ),
});

export const agentAnswerAckSchema = z.object({
  questionIds: z
    .array(z.uuid())
    .min(1)
    .max(agentQuestionClaimLimit)
    .describe(
      'The `payload.questionId` of each answer the forwarder has written to the agent’s inbox.',
    ),
});

export const agentAnswerAckResultSchema = z.object({
  delivered: z.array(z.uuid()).describe('Questions that moved to `delivered`.'),
  ignoredIds: z
    .array(z.uuid())
    .describe(
      'Ids that are not this key’s questions or are not waiting to be delivered, such as one acknowledged already.',
    ),
});

export type AgentAnswerAckResult = z.infer<typeof agentAnswerAckResultSchema>;
