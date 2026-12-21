import { z } from 'zod';

export const sessionLineSchema = z.object({
  type: z.literal('session'),
  sessionId: z.string().describe('Claude Code session id'),
  model: z.string().describe('Model the session runs'),
  pluginErrors: z
    .array(
      z.object({
        plugin: z.string().describe('Plugin that failed to load'),
        message: z.string().describe('Why it failed'),
      }),
    )
    .describe('Plugin load errors the SDK reported at session start'),
});

export type SessionLine = z.infer<typeof sessionLineSchema>;
