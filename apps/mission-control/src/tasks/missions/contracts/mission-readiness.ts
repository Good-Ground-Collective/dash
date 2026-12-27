import { z } from 'zod';

export const missionReadinessCheckIds = [
  'breakdown',
  'github',
  'bench',
  'host',
  'claude',
] as const;

export const missionReadinessParamsSchema = z.object({
  id: z
    .string()
    .min(1)
    .describe('The tracker node id of an initiative or epic.'),
});

export const missionReadinessQuerySchema = z.object({
  agentId: z.uuid().describe('The agent the mission would run as.'),
  benchId: z
    .string()
    .min(1)
    .optional()
    .describe(
      'The bench to run on. Without it, the agent’s default bench, else your own default bench.',
    ),
  claudeTokenId: z
    .uuid()
    .optional()
    .describe(
      'The Claude token to draw on. Without it, the one the agent would get at claim.',
    ),
  ticketsInFlight: z.coerce
    .number()
    .int()
    .min(0)
    .default(1)
    .describe(
      'How many tickets the mission would work at once. It takes one slot more than that.',
    ),
});

export const missionReadinessResultSchema = z.object({
  status: z.enum(['pass', 'warn', 'fail']),
  detail: z.string().nullable(),
});

export const missionReadinessResponseSchema = z.object({
  ready: z.boolean().describe('True when no check fails.'),
  checks: z.array(
    missionReadinessResultSchema.extend({
      id: z.enum(missionReadinessCheckIds),
    }),
  ),
});

export type MissionReadinessResult = z.infer<
  typeof missionReadinessResultSchema
>;
export type MissionReadinessReport = z.infer<
  typeof missionReadinessResponseSchema
>;
