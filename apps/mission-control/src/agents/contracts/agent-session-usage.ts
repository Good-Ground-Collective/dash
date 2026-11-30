import { z } from 'zod';

import { agentUsageMeasureSchema } from '#src/agents/definitions/agent-usage-measure/agent-usage-measure.ts';

export const agentSessionUsageSchema = z.object({
  inputTokens: z.number().nonnegative(),
  outputTokens: z.number().nonnegative(),
  cacheReadTokens: z.number().nonnegative(),
  cacheCreationTokens: z.number().nonnegative(),
  costUsd: z
    .number()
    .nonnegative()
    .describe('Cost in US dollars, as the harness reported it.'),
  models: z
    .array(z.string())
    .describe('Every model the session used, sorted by name.'),
});

export type AgentSessionUsage = z.infer<typeof agentSessionUsageSchema>;

/** A session's usage totals, keyed the way sessions are: by the principal that reported and its session id. Published as `agent.session.usage.updated`. */
export const agentSessionUsageTotalsSchema = z.object({
  reportedBy: z.uuid(),
  sessionId: z.string(),
  usage: agentSessionUsageSchema,
});

export type AgentSessionUsageTotals = z.infer<
  typeof agentSessionUsageTotalsSchema
>;

/** One usage figure for one series over one interval, as a harness reported it. */
export const agentUsageSampleSchema = z.object({
  sessionId: z.string().min(1),
  measure: agentUsageMeasureSchema,
  model: z
    .string()
    .describe('The model that did the work, or empty when none was named.'),
  series: z
    .string()
    .describe(
      'Tells apart series that share a session, measure and model, so points differing in some other attribute add up instead of replacing each other.',
    ),
  startTimeUnixNano: z
    .bigint()
    .describe(
      'When the interval began. Delta points have distinct starts; cumulative points keep one.',
    ),
  timeUnixNano: z
    .bigint()
    .describe(
      'When the value was read. Of two points for one interval, the later wins.',
    ),
  value: z.number().nonnegative(),
});

export type AgentUsageSample = z.infer<typeof agentUsageSampleSchema>;
