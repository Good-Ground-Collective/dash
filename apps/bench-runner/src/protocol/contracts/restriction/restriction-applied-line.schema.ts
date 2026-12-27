import { z } from 'zod';

export const restrictionAppliedLineSchema = z.object({
  type: z.literal('restriction.applied'),
  disabledPlugins: z
    .array(z.string())
    .describe('Plugins Claude Code was started with turned off'),
  mcpServers: z
    .array(z.string())
    .describe('The only MCP servers Claude Code was started with'),
});

export type RestrictionAppliedLine = z.infer<
  typeof restrictionAppliedLineSchema
>;
