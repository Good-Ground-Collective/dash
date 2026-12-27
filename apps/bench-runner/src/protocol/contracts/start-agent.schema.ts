import { z } from 'zod';

import { pluginIdsSchema } from '#src/protocol/contracts/restriction/plugin-ids.schema.ts';

export const startAgentSchema = z.object({
  id: z.string().min(1).describe('The agent the run is for'),
  name: z.string().min(1).describe('The name of the agent'),
  persona: z
    .string()
    .max(8000)
    .optional()
    .describe(
      'Added to the system prompt ahead of the instructions of the task',
    ),
  enablePlugins: pluginIdsSchema.describe(
    'Plugins the run turns on, as name@marketplace',
  ),
  disablePlugins: pluginIdsSchema.describe(
    'Installed plugins the run turns off, as name@marketplace',
  ),
});

export type StartAgent = z.infer<typeof startAgentSchema>;
