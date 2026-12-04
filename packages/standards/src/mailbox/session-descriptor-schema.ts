import { z } from 'zod';

/** The optional `session.json` in a session folder; a session without one is a worker. */
export const sessionDescriptorSchema = z.object({
  role: z
    .enum(['orchestrator', 'worker'])
    .describe(
      'Whether the session coordinates other sessions or does the work.',
    ),
});

export type SessionDescriptor = z.infer<typeof sessionDescriptorSchema>;
