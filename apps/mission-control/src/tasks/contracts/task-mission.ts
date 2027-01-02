import { sandboxMarkSchema } from '@dash/integrations-core';
import { z } from 'zod';

import { threadScopeKindSchema } from '#src/tasks/definitions/task-states/task-states.ts';

/** A GitHub login, bots included. Kept this narrow because it lands in a shell command. */
const trustedLoginSchema = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,38}(?:\[bot\])?$/u, 'Not a GitHub login');

/** A git branch name with nothing a shell would read as more than the name. */
export const baseBranchSchema = z
  .string()
  .max(255)
  .regex(/^[\w.][\w./+@-]*$/u, 'Not a branch name');

/** How a mission was asked to run. */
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
  sandbox: sandboxMarkSchema
    .default('container')
    .describe(
      'Where the mission runs, decided by Mission Control when it starts: `host` on a Mac itself, else `container`.',
    ),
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

/** Where the pause, resume and stop of a mission stand on its task. */
export const missionRunControlFields = {
  pauseRequestedAt: z
    .date()
    .nullable()
    .describe(
      "When a member asked a mission to pause, until the bench's next read of its messages takes the request, or `null` when none waits.",
    ),
  pausedAt: z
    .date()
    .nullable()
    .describe('When the mission was paused, or `null` while it is not.'),
  resumeRequestedAt: z
    .date()
    .nullable()
    .describe(
      "When a member asked a paused mission on a bench to resume, until the bench's next read of its messages takes the request, or `null` when none waits.",
    ),
  stopRequestedAt: z
    .date()
    .nullable()
    .describe(
      'When a member asked the mission to stop, or `null` when nobody has.',
    ),
  stopServedAt: z
    .date()
    .nullable()
    .describe(
      "When the current claim's bench was told to stop the mission, or `null` while it has not been.",
    ),
};

/** What a bench is told to do with a mission it holds. */
export const missionRunControlSchema = z.enum(['pause', 'resume', 'stop']);

export type MissionRunControl = z.infer<typeof missionRunControlSchema>;
