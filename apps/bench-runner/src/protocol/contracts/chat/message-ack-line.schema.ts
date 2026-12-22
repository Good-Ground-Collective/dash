import { z } from 'zod';

export const messageAckLineSchema = z.object({
  type: z.literal('message.ack'),
  id: z.string().describe('The id of the message line the runner queued'),
});

export type MessageAckLine = z.infer<typeof messageAckLineSchema>;
