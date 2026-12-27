import { z } from 'zod';

export const readyLineSchema = z.object({
  type: z.literal('ready'),
  protocol: z
    .union([z.literal(1), z.literal(2)])
    .describe('Protocol version of the start line the runner took'),
  runnerVersion: z.string().describe('Version of this runner'),
  sdkVersion: z.string().describe('Version of the Agent SDK it embeds'),
});

export type ReadyLine = z.infer<typeof readyLineSchema>;
