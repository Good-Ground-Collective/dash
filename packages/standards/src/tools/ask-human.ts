import { z } from 'zod';

import { agentQuestion } from '#src/messages/agent/agent-question.js';
import { ToolDefinition } from '#src/tools/tool-definition.js';

/** Asks the owner something and returns at once. Dash fills in who is asking, so the input is an `agent.question` payload without those fields. */
export const askHuman = new ToolDefinition({
  name: 'ask_human',
  version: '1.0',
  input: agentQuestion.payload.omit({
    sessionId: true,
    agentId: true,
    harness: true,
    toolUseId: true,
    permission: true,
    to: true,
  }),
  output: z.object({
    questionId: z
      .uuid()
      .describe(
        'The ID of the question just asked. Pass it to `get_answer` to read the reply.',
      ),
  }),
});

export type AskHumanInput = z.input<typeof askHuman.input>;

export type AskHumanOutput = z.infer<typeof askHuman.output>;
