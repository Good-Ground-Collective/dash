import { z } from 'zod';

export const messagesDoneLineSchema = z
  .object({
    type: z.literal('messages.done'),
    count: z
      .number()
      .int()
      .nonnegative()
      .describe('How many message lines the fetch wrote ahead of this line'),
    askId: z
      .number()
      .int()
      .positive()
      .optional()
      .describe('The askId of the ask answered, when it had one'),
  })
  .describe('Answers one messages.wanted line');

export type MessagesDoneLine = z.infer<typeof messagesDoneLineSchema>;
