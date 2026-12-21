import { z } from 'zod';

export const readyLineSchema = z.object({
  type: z.literal('ready'),
  protocol: z.literal(1).describe('Protocol version the runner speaks'),
  runnerVersion: z.string().describe('Version of this runner'),
  sdkVersion: z.string().describe('Version of the Agent SDK it embeds'),
});

export type ReadyLine = z.infer<typeof readyLineSchema>;
