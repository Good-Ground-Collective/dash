import { z } from 'zod';

import { effortLevels } from '#src/protocol/contracts/settings/effort-level.schema.ts';

export const sessionOptionsLineSchema = z.object({
  type: z.literal('session.options'),
  models: z
    .array(
      z.object({
        id: z.string().describe('What selects this model, such as `sonnet`'),
        name: z.string().describe('The name the owner reads'),
        resolvedModel: z
          .string()
          .optional()
          .describe(
            'The full model id the session line reports for this model; absent when Claude Code gives none',
          ),
        effortLevels: z
          .array(z.enum(effortLevels))
          .describe('The effort levels it takes; empty when it takes none'),
      }),
    )
    .describe('The models the session can run on'),
  commands: z
    .array(
      z.object({
        name: z.string().describe('What follows the slash'),
        description: z.string().describe('What the command does'),
        argumentHint: z.string().describe('What the command takes'),
        aliases: z
          .array(z.string())
          .describe('Other names for it; empty when it has none'),
      }),
    )
    .describe('The slash commands a message can start with'),
});

export type SessionOptionsLine = z.infer<typeof sessionOptionsLineSchema>;
