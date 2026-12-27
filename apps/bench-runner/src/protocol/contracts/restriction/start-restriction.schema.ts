import { z } from 'zod';

import { pluginIdsSchema } from '#src/protocol/contracts/restriction/plugin-ids.schema.ts';

const stdioMcpServerSchema = z.object({
  command: z.string().min(1).describe('The program that is the server'),
  args: z.array(z.string()).describe('The arguments of the program'),
  env: z
    .record(z.string(), z.string())
    .describe('Variables set for the program'),
  alwaysLoad: z
    .boolean()
    .default(false)
    .describe('Whether its tools are in every prompt, never deferred'),
});

export const startRestrictionSchema = z.object({
  disablePlugins: pluginIdsSchema.describe(
    'Installed plugins the run turns off, as name@marketplace',
  ),
  onlyMcpServers: z
    .record(z.string().min(1), stdioMcpServerSchema)
    .describe('The only MCP servers the run loads, by name'),
});

export type StartRestriction = z.infer<typeof startRestrictionSchema>;
