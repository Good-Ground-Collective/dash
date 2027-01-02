import { missionStatus } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';
import {
  taskNetworkSchema,
  taskStateSchema,
} from '#lib/api/tasks/task-contracts.ts';
import { reportedCharacterHueSchema } from '#lib/theme/character-hue.ts';

/** The latest stop asked for over a mission's session: `deliveredAt` is null until a forwarder has written it to the session's inbox, and `expiredAt` is set once Mission Control stopped offering it. */
export const missionStopSchema = z.object({
  requestedAt: z.coerce.date(),
  deliveredAt: z.coerce.date().nullable(),
  expiredAt: z.coerce.date().nullable(),
});

/** `POST /objectives/:id/mission/stop`: the pending stop, new or already waiting. */
export const missionStopRequestedSchema = z.object({
  stop: z.object({ id: z.string(), requestedAt: z.coerce.date() }),
});

/** The initiative whose mission an epic with none of its own is shown. */
export const missionCoverSchema = z.object({
  kind: z.literal('initiative'),
  id: z.string(),
  title: z.string(),
});

/** The latest mission snapshot Mission Control holds over an objective. */
export const objectiveMissionReportSchema = missionStatus.payload
  .pick({ sessionId: true, harness: true, status: true })
  .extend({
    repository: z.string().nullable(),
    reportedAt: z.coerce.date(),
    receivedAt: z.coerce.date(),
    stop: missionStopSchema.nullable(),
    coveredBy: missionCoverSchema.nullable().default(null),
  });

/**
 * The chat of the mission the person started on the objective: their open one, else the one that
 * ended last. `taskId` takes the pause, resume and stop routes, `threadId` opens the chat.
 */
export const missionChatSchema = z.object({
  threadId: z.string(),
  taskId: z.string(),
  state: taskStateSchema,
  network: taskNetworkSchema,
  agentId: z.string().nullable(),
  agentName: z.string().nullable(),
  agentHue: reportedCharacterHueSchema.default('neutral'),
  benchId: z.string().nullable(),
  benchName: z.string(),
  claudeTokenId: z.string().nullable(),
  claudeTokenLabel: z.string().nullable().default(null),
  spendUsd: z.number().default(0),
  trustedLogins: z.array(z.string()),
  baseBranch: z.string(),
  ticketsInFlight: z.number().int(),
  pausedAt: z.coerce.date().nullable(),
  pauseRequestedAt: z.coerce.date().nullable(),
  stopRequestedAt: z.coerce.date().nullable(),
  coveredBy: missionCoverSchema
    .optional()
    .describe('Present when the chat runs the covering initiative’s mission.'),
});

/** `GET /objectives/:id/mission`. */
export const objectiveMissionResponseSchema = z.object({
  mission: objectiveMissionReportSchema.nullable(),
  missionChat: missionChatSchema.nullable().default(null),
});

/** A GitHub login, bots included, as Mission Control accepts one for a trusted reviewer. */
export const trustedLoginSchema = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,38}(?:\[bot\])?$/u);

/** A branch name as Mission Control accepts one. */
export const baseBranchSchema = z
  .string()
  .max(255)
  .regex(/^[\w.][\w./+@-]*$/u);

export const ticketsInFlightSchema = z.number().int().min(1).max(20);

/** The `owner/name` a mission or a preparation chat is asked to work in. */
export const missionRepositorySchema = z.string().min(1).max(200);

/** The body of `POST /objectives/:id/mission/start`. */
export const missionStartRequestSchema = z.object({
  agentId: z.uuid(),
  benchId: z.uuid().optional(),
  claudeTokenId: z.uuid().optional(),
  trustedLogins: z.array(trustedLoginSchema).min(1).max(50),
  baseBranch: baseBranchSchema,
  ticketsInFlight: ticketsInFlightSchema,
  hostConfirmed: z.boolean().optional(),
  network: z.literal('local').optional(),
  repository: missionRepositorySchema
    .optional()
    .describe('Ignored when the objective has a repository of its own.'),
});

export const startedMissionSchema = z.object({
  threadId: z.uuid(),
  taskId: z.uuid(),
});

/** The body of `POST /objectives/:id/mission/prepare`, which starts or finds a preparation chat. */
export const preparationStartRequestSchema = missionStartRequestSchema.pick({
  agentId: true,
  benchId: true,
  network: true,
  repository: true,
});

/** The chat a preparation start answers with, whether it just started it or it was already open. */
export const preparationChatSchema = startedMissionSchema;

/** Whether preparing in chat would help, and whether and where it can run. */
export const missionPreparationSchema = z.object({
  helps: z.boolean(),
  available: z.boolean(),
  repository: z
    .string()
    .nullable()
    .describe(
      'The repository the objective has, for a mission as for a chat, `null` to pick one.',
    ),
  suggestedRepositories: z.array(z.string()),
});

/** The 409 body that names the mission already running on the objective. */
export const missionAlreadyRunningSchema = z.object({
  code: z.literal('MISSION_ALREADY_RUNNING'),
  threadId: z.uuid(),
});

/** The checks the Start mission sheet has words of its own for. */
export const missionReadinessCheckIds = [
  'breakdown',
  'github',
  'bench',
  'host',
  'claude',
  'jira',
] as const;

export const missionReadinessCheckSchema = z.object({
  id: z
    .string()
    .describe('Any text, so that a newer Mission Control can add checks.'),
  status: z.enum(['pass', 'warn', 'fail']),
  detail: z.string().nullable(),
});

/** `GET /objectives/:id/mission/readiness`. */
export const missionReadinessSchema = z.object({
  ready: z.boolean(),
  checks: z.array(missionReadinessCheckSchema),
  preparation: z
    .union([
      missionPreparationSchema,
      missionPreparationSchema.pick({ helps: true }),
    ])
    .optional()
    .describe(
      'Older Mission Control leaves it out, or says only whether a chat would help.',
    ),
});

export type MissionCover = z.infer<typeof missionCoverSchema>;

export type MissionChat = z.infer<typeof missionChatSchema>;

export type ObjectiveMissionRead = z.infer<
  typeof objectiveMissionResponseSchema
>;

export type ObjectiveMissionReport = z.infer<
  typeof objectiveMissionReportSchema
>;

export type MissionStartRequest = z.infer<typeof missionStartRequestSchema>;

export type StartedMission = z.infer<typeof startedMissionSchema>;

export type MissionPreparation = z.infer<typeof missionPreparationSchema>;

export type PreparationStartRequest = z.infer<
  typeof preparationStartRequestSchema
>;

export type PreparationChat = z.infer<typeof preparationChatSchema>;

export type MissionReadiness = z.infer<typeof missionReadinessSchema>;

export type MissionReadinessCheckId = (typeof missionReadinessCheckIds)[number];

export type MissionReadinessCheck = z.infer<typeof missionReadinessCheckSchema>;

export type MissionStopRequested = z.infer<typeof missionStopRequestedSchema>;

export type MissionStatusReport = ObjectiveMissionReport['status'];

export type MissionItem = MissionStatusReport['done'][number];
