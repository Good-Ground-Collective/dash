import { z } from 'zod';

export const agentUsageMeasures = [
  'input_tokens',
  'output_tokens',
  'cache_read_tokens',
  'cache_creation_tokens',
  'cost_usd',
] as const;

export const agentUsageMeasureSchema = z
  .enum(agentUsageMeasures)
  .describe(
    'What a usage figure counts: tokens by type, or cost in US dollars. Dash’s own names, whatever the harness calls them.',
  );

export type AgentUsageMeasure = z.infer<typeof agentUsageMeasureSchema>;
