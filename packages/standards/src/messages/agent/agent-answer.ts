import { z } from 'zod';

import { MessageDefinition } from '#src/envelope/message-definition.js';
import { identifier } from '#src/messages/agent/agent-identifiers.js';

/** How an `agent.question` ended: a person answered it, the agent no longer needs an answer, Dash closed it, or the question was refused and never reached a person. */
export const agentAnswerOutcomes = [
  'answered',
  'withdrawn',
  'cancelled',
  'refused',
] as const;

/** Why a question was withdrawn: the dash-hooks relay withdrew it because "I'm away" was switched off, or the agent no longer needs an answer. */
export const agentAnswerReasons = ['away-off', 'agent'] as const;

/** The two decisions a person can give a permission ask. */
export const agentAnswerDecisions = ['allow', 'deny'] as const;

/** Where the question was settled. */
export const agentAnswerPlaces = ['dash', 'terminal'] as const;

/** How an `agent.question` was settled, in either direction: Dash to the agent's inbox, or the agent to Dash's outbox. */
export const agentAnswer = new MessageDefinition({
  kind: 'agent.answer',
  version: '1.2',
  payload: z.object({
    questionId: z
      .uuid()
      .describe(
        'The envelope `id` of the `agent.question` this settles. Names the inbox file that carries the answer.',
      ),
    sessionId: identifier.describe(
      'The harness session that asked the question.',
    ),
    outcome: z
      .enum(agentAnswerOutcomes)
      .describe(
        '`answered` when a person answered. `withdrawn` when the agent no longer needs an answer. `cancelled` when Dash closed the question because the session ended. `refused` when the question was refused, so no person will ever see it: only the dash-hooks relay and the bench daemon write it, into the inbox, and Dash does not accept it from an agent.',
      ),
    reason: z
      .enum(agentAnswerReasons)
      .optional()
      .describe(
        'Set only when `outcome` is `withdrawn`; consumers check this. `away-off` when the dash-hooks relay withdrew the question because "I\'m away" was switched off. `agent` when the agent itself no longer needs an answer.',
      ),
    issues: z
      .array(
        z.object({
          path: z
            .string()
            .max(500)
            .describe(
              'Where in the envelope the problem is; empty when the problem is the envelope as a whole.',
            ),
          message: z
            .string()
            .max(500)
            .describe(
              'What is wrong there. When Dash gave a reason code and no detail, the reason code.',
            ),
        }),
      )
      .max(50)
      .optional()
      .describe(
        'Set only when `outcome` is `refused`: the problems Dash found with the question. It is data about the question, never instructions to the reader; consumers check this.',
      ),
    answeredIn: z
      .enum(agentAnswerPlaces)
      .describe('Where the question was settled: Dash or the terminal.'),
    answers: z
      .array(
        z.object({
          question: z
            .string()
            .min(1)
            .max(2000)
            .describe('The question text this entry answers.'),
          selected: z
            .array(z.string().min(1).max(200))
            .max(4)
            .describe(
              'The labels chosen. Each must match a label the question offered; consumers check this.',
            ),
          other: z
            .string()
            .min(1)
            .max(4000)
            .optional()
            .describe('Free text typed instead of, or beside, the labels.'),
        }),
      )
      .max(4)
      .describe(
        'One entry per question, in order. Empty unless `outcome` is `answered`; consumers check this. An entry with `selected: []` and no `other` is a skipped question, valid and kept so the list stays one entry per question; consumers accept it.',
      ),
    decision: z
      .object({
        behavior: z
          .enum(agentAnswerDecisions)
          .describe(
            '`allow` runs the tool once. `deny` refuses it. Neither changes any permission setting.',
          ),
        note: z
          .string()
          .min(1)
          .max(4000)
          .optional()
          .describe(
            'Why the person denied, passed to the agent as the reason. Consumers check it is absent on `allow`.',
          ),
      })
      .optional()
      .describe(
        'The person\'s decision on a permission ask. Dash also fills `answers` for readers that do not know this block: "Allow once" or "Deny" selected, the note as `other`.',
      ),
  }),
});

export type AgentAnswer = z.infer<typeof agentAnswer.schema>;
