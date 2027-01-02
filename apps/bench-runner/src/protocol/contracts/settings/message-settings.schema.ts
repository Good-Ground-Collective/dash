import { z } from 'zod';

import { effortLevelSchema } from '#src/protocol/contracts/settings/effort-level.schema.ts';

export const messageSettingsSchema = z.object({
  model: z
    .string()
    .min(1)
    .nullable()
    .optional()
    .describe('The model from this message on; null is the default'),
  effort: effortLevelSchema
    .nullable()
    .optional()
    .catch(undefined)
    .describe('The effort from this message on; null is the default'),
});

export type MessageSettings = z.infer<typeof messageSettingsSchema>;
