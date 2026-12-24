import { z } from 'zod';

import { threadScopeKindSchema } from '#src/tasks/definitions/task-states/task-states.ts';

/** A GitHub login, bots included. Kept this narrow because it lands in a shell command. */
const trustedLoginSchema = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,38}(?:\[bot\])?$/u, 'Not a GitHub login');

/** A git branch name with nothing a shell would read as more than the name. */
const baseBranchSchema = z
  .string()
  .max(255)
  .regex(/^[\w.][\w./+@-]*$/u, 'Not a branch name');

/** How the owner asked a mission to run. */
export const missionSettingsSchema = z.object({
  trustedLogins: z
    .array(trustedLoginSchema)
    .min(1)
    .max(50)
    .describe('The reviewers whose reviews the mission acts on.'),
  baseBranch: baseBranchSchema.describe(
    'The branch the mission branches from and merges into.',
  ),
  ticketsInFlight: z
    .int()
    .min(1)
    .max(20)
    .describe('The most tickets the mission works on at once.'),
});

export type MissionSettings = z.infer<typeof missionSettingsSchema>;

/** What makes a chat task a mission. */
export const taskMissionSchema = z.object({
  objectiveId: z
    .string()
    .describe('The objective, as `GET /objectives` names it.'),
  scopeKind: threadScopeKindSchema,
  scopeId: z
    .string()
    .describe(
      'What `flight-rules mission` takes: an issue number, a Project number or a Jira key.',
    ),
  settings: missionSettingsSchema,
});

export type TaskMission = z.infer<typeof taskMissionSchema>;

/** What a bench is told to do with a mission it holds. */
export const missionControlSchema = z.enum(['pause', 'resume', 'stop']);

export type MissionControl = z.infer<typeof missionControlSchema>;
