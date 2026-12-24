import { z } from 'zod';

export const messagesWantedLineSchema = z
  .object({
    type: z.literal('messages.wanted'),
    mode: z
      .enum(['once', 'idle'])
      .describe(
        '`once` at a step boundary, answered by one fetch; `idle` between turns, until delivery',
      ),
    askId: z
      .number()
      .int()
      .positive()
      .optional()
      .describe('Names a `once` ask, for its answer to repeat'),
  })
  .describe('The session can take in the messages the owner has waiting');

export type MessagesWantedLine = z.infer<typeof messagesWantedLineSchema>;
