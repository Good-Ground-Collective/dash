import { z } from 'zod';

import { pickedRepositorySchema } from '#src/tasks/missions/contracts/picked-repository.ts';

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
  repository: pickedRepositorySchema
    .optional()
    .describe(
      'The repository picked to work in, as `owner/name`. Ignored when the objective has one of its own.',
    ),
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

export const missionPreparationSchema = z.object({
  helps: z
    .boolean()
    .describe(
      'True when planning work is left that a preparation chat could do. Always false for Jira.',
    ),
  available: z.boolean().describe('True when a preparation chat can run now.'),
  reason: z
    .string()
    .nullable()
    .describe('Why a preparation chat can’t run. Null when it can.'),
  repository: z
    .string()
    .nullable()
    .describe(
      'The `owner/name` a preparation chat would work in: the epic’s own, or the one an initiative’s open epics share. Otherwise null.',
    ),
  suggestedRepositories: z
    .array(z.string())
    .describe(
      'The repositories of an initiative’s open epics to choose from when they share none. Otherwise empty.',
    ),
});

export const missionReadinessResponseSchema = z.object({
  ready: z.boolean().describe('True when no check fails.'),
  checks: z.array(
    missionReadinessResultSchema.extend({
      id: z.enum(missionReadinessCheckIds),
    }),
  ),
  preparation: missionPreparationSchema.describe(
    'Whether to offer a chat that does the planning work left on the objective.',
  ),
});

export type MissionReadinessResult = z.infer<
  typeof missionReadinessResultSchema
>;
export type MissionReadinessReport = z.infer<
  typeof missionReadinessResponseSchema
>;
