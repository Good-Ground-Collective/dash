import { z } from 'zod';

import { agentAnswer } from '#src/messages/agent/agent-answer.js';
import { ToolDefinition } from '#src/tools/tool-definition.js';

/** The states of a question: still waiting for a reply, or settled with an answer. */
export const getAnswerStatuses = ['open', 'closed'] as const;

/** Reads the reply to a question asked with `ask_human`. Reading never removes the answer, so asking again gives the same result. */
export const getAnswer = new ToolDefinition({
  name: 'get_answer',
  version: '1.0',
  input: z.object({
    questionId: z
      .uuid()
      .describe('The `questionId` that `ask_human` returned.'),
  }),
  output: z.object({
    status: z
      .enum(getAnswerStatuses)
      .describe(
        '`open` when nobody has settled the question yet. `closed` when it has an `answer`, which says how it ended in its `outcome`.',
      ),
    answer: agentAnswer.payload
      .optional()
      .describe('Set when `status` is `closed`; consumers check this.'),
  }),
});

export type GetAnswerInput = z.input<typeof getAnswer.input>;

export type GetAnswerOutput = z.infer<typeof getAnswer.output>;
