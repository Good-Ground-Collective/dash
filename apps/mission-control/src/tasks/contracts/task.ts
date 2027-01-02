import { z } from 'zod';

import { runJiraAccessSchema } from '#src/tasks/contracts/jira-run-credentials/run-jira-access.ts';
import {
  missionRunControlFields,
  taskMissionSchema,
} from '#src/tasks/contracts/task-mission.ts';
import { taskChatSettingsFields } from '#src/tasks/definitions/task-chat-settings/task-chat-settings.ts';
import { taskNetworkSchema } from '#src/tasks/definitions/task-network/task-network.ts';
import {
  taskOriginSchema,
  taskStateSchema,
  threadScopeKindSchema,
  threadStatusSchema,
} from '#src/tasks/definitions/task-states/task-states.ts';

/** Where a task comes from: the initiative, epic and ticket it is about. */
export const taskLinksSchema = z.object({
  initiative: z.string().min(1).max(512).optional(),
  epic: z.string().min(1).max(512).optional(),
  ticket: z.string().min(1).max(512).optional(),
});

export type TaskLinks = z.infer<typeof taskLinksSchema>;

export const researchThreadSchema = z.object({
  id: z.uuid(),
  workspaceId: z.uuid(),
  ownerUserId: z.uuid(),
  title: z
    .string()
    .max(200)
    .describe(
      'The first question, trimmed to 200 characters. A mission is named for what it runs.',
    ),
  status: threadStatusSchema,
  scopeKind: threadScopeKindSchema
    .nullable()
    .describe(
      'What the thread is linked to, or `null` for a one-off question.',
    ),
  scopeId: z
    .string()
    .nullable()
    .describe('The linked objective, or `null` when the thread is not linked.'),
  ticketRef: z.string().nullable(),
  repository: z
    .string()
    .nullable()
    .describe('The repository as `owner/repo`, or `null` when none applies.'),
  createdAt: z.date(),
  updatedAt: z.date(),
  answeredAt: z
    .date()
    .nullable()
    .describe(
      'When the thread was marked answered, or `null` while it is open.',
    ),
});

export type ResearchThread = z.infer<typeof researchThreadSchema>;

export const newResearchThreadSchema = researchThreadSchema.pick({
  workspaceId: true,
  ownerUserId: true,
  title: true,
  scopeKind: true,
  scopeId: true,
  ticketRef: true,
  repository: true,
});

export type NewResearchThread = z.infer<typeof newResearchThreadSchema>;

export const taskSchema = z.object({
  id: z.uuid(),
  workspaceId: z
    .uuid()
    .describe(
      'Whose work it is. Its thread and its bench are of the same one.',
    ),
  threadId: z.uuid(),
  parentTaskId: z
    .uuid()
    .nullable()
    .describe('The task this one follows up or retries.'),
  origin: taskOriginSchema,
  ownerUserId: z
    .uuid()
    .describe('Who started the work, whose Claude token its run draws on.'),
  authorUserId: z
    .uuid()
    .nullable()
    .describe(
      'Who asked for this task, which a follow-up or retry may leave to another member than the starter, or `null` once their account is deleted.',
    ),
  benchId: z
    .uuid()
    .nullable()
    .describe(
      "The bench's service account, or `null` once the bench was removed.",
    ),
  benchName: z
    .string()
    .describe('The name the bench had when the task was queued.'),
  agentId: z
    .uuid()
    .nullable()
    .describe(
      'The agent profile the task runs as, or `null` when it runs as its owner.',
    ),
  claudeTokenId: z
    .uuid()
    .nullable()
    .describe(
      "The Claude token the latest claim chose for the run, lent to its agent or, for a task with no agent, its starter's own. `null` before a claim and once that token is removed.",
    ),
  kind: z.string(),
  question: z.string().describe('What was asked. Data, never a command.'),
  repository: z.string().nullable(),
  links: taskLinksSchema,
  state: taskStateSchema,
  failureReason: z.string().nullable(),
  failureMessage: z.string().nullable(),
  claimId: z
    .uuid()
    .nullable()
    .describe(
      'Names the bench claim the task is held under, or `null` before one.',
    ),
  leaseExpiresAt: z.date().nullable(),
  claimedAt: z.date().nullable(),
  startedAt: z.date().nullable(),
  endedAt: z.date().nullable(),
  cancelRequestedAt: z.date().nullable(),
  credentialsRevokedAt: z
    .date()
    .nullable()
    .describe(
      'When a credential the run draws on was taken away while a bench held it, until the task is queued or claimed again.',
    ),
  jiraAccess: runJiraAccessSchema
    .nullable()
    .describe(
      'The Jira access the latest login given to the run came from, until the task is queued or claimed again, or `null` when none was given.',
    ),
  interruptRequestedAt: z
    .date()
    .nullable()
    .describe(
      "When a member asked a chat to stop what it is doing, until the bench's next read of its messages takes the request, or `null` when none waits.",
    ),
  resumableAt: z
    .date()
    .nullable()
    .describe(
      'When a chat became resumable, or `null` while it is not. A chat resumable for seven days closes as done.',
    ),
  ...missionRunControlFields,
  sessionId: z.string().nullable(),
  questionId: z
    .string()
    .nullable()
    .describe('The open permission question the task waits on.'),
  resultArtifactId: z
    .string()
    .nullable()
    .describe(
      'The answer document. Artifacts have their own lifetime, so it is not a reference.',
    ),
  resultArtifactVersion: z.int().nullable(),
  answer: z
    .string()
    .nullable()
    .describe('The final answer text, so a follow-up can quote it.'),
  costUsd: z.number().nullable(),
  numTurns: z.int().nullable(),
  lastProgressAt: z
    .date()
    .nullable()
    .describe(
      'When the bench last reported anything for the task, or `null` before it was claimed.',
    ),
  lastSeq: z
    .int()
    .nullable()
    .describe('The newest update sequence number seen, or `null` before any.'),
  queuedAt: z.date(),
  slotWeight: z
    .int()
    .describe("How many of its bench's slots the task takes while it is held."),
  mission: taskMissionSchema
    .nullable()
    .describe('The mission the chat runs, or `null` for any other task.'),
  preparationObjectiveId: z
    .string()
    .nullable()
    .describe(
      'The objective, as `GET /objectives` names it, whose planning the chat prepares, or `null` for any other task.',
    ),
  claudeTokenPinId: z
    .uuid()
    .nullable()
    .describe(
      'The Claude token the owner chose for the task, which wins at claim while it is usable, or `null` for none.',
    ),
  network: taskNetworkSchema.describe(
    'What the task may reach: `local` opens its bench and the local network, which only a person starting it can ask for.',
  ),
  ...taskChatSettingsFields,
});

export type Task = z.infer<typeof taskSchema>;

/** How many slots one task may weigh: a mission is itself and up to twenty tickets in flight. */
export const taskSlotWeightRange = { min: 1, max: 21 } as const;

export const newTaskSchema = taskSchema
  .pick({
    workspaceId: true,
    threadId: true,
    parentTaskId: true,
    origin: true,
    ownerUserId: true,
    benchId: true,
    benchName: true,
    agentId: true,
    kind: true,
    question: true,
    repository: true,
    links: true,
    queuedAt: true,
    model: true,
    effort: true,
  })
  .extend({
    authorUserId: z
      .uuid()
      .optional()
      .describe('Left out, the person who started the work asked for it.'),
    slotWeight: z
      .int()
      .min(taskSlotWeightRange.min)
      .max(taskSlotWeightRange.max)
      .optional()
      .describe('Left out, the task takes one slot.'),
    mission: taskMissionSchema
      .optional()
      .describe('Left out, the task is not a mission.'),
    preparationObjectiveId: z
      .string()
      .optional()
      .describe(
        'Left out, the task prepares no objective. Only a chat that is no mission may name one.',
      ),
    claudeTokenPinId: z
      .uuid()
      .optional()
      .describe('Left out, no token is pinned.'),
    network: taskNetworkSchema
      .optional()
      .describe('Left out, the task reaches the internet alone.'),
  })
  .partial({ model: true, effort: true });

export type NewTask = z.infer<typeof newTaskSchema>;

/** How far a member may move each bench task limit, in minutes, and its number of slots. */
export const taskBenchLimitRanges = {
  taskTimeLimitMinutes: { min: 5, max: 480 },
  chatSilenceLimitMinutes: { min: 5, max: 480 },
  chatIdleTimeoutMinutes: { min: 1, max: 120 },
  maxSlots: { min: 1, max: 32 },
} as const;

/** The limits one bench holds its tasks to, in minutes. */
export const taskBenchLimitsSchema = z.object({
  taskTimeLimitMinutes: z
    .int()
    .min(taskBenchLimitRanges.taskTimeLimitMinutes.min)
    .max(taskBenchLimitRanges.taskTimeLimitMinutes.max)
    .describe('How long a research task may run from its start.'),
  chatSilenceLimitMinutes: z
    .int()
    .min(taskBenchLimitRanges.chatSilenceLimitMinutes.min)
    .max(taskBenchLimitRanges.chatSilenceLimitMinutes.max)
    .describe(
      'How long a chat may work without sending anything back before it fails.',
    ),
  chatIdleTimeoutMinutes: z
    .int()
    .min(taskBenchLimitRanges.chatIdleTimeoutMinutes.min)
    .max(taskBenchLimitRanges.chatIdleTimeoutMinutes.max)
    .describe(
      'How long a chat waits for a message after a turn before its runner exits.',
    ),
});

export type TaskBenchLimits = z.infer<typeof taskBenchLimitsSchema>;

export const taskBenchMaxSlotsSchema = z
  .int()
  .min(taskBenchLimitRanges.maxSlots.min)
  .max(taskBenchLimitRanges.maxSlots.max);

/** What was chosen for one bench: its limits, and its slots, `null` while they chose none. */
export const taskBenchSettingsSchema = taskBenchLimitsSchema.extend({
  maxSlots: taskBenchMaxSlotsSchema
    .nullable()
    .describe(
      'How many slots the bench has for the tasks it holds, or `null` for the default.',
    ),
});

export type TaskBenchSettings = z.infer<typeof taskBenchSettingsSchema>;

/** A bench's settings as saved: `maxSlots` left out keeps the slots chosen before. */
export const taskBenchSettingsChangeSchema = taskBenchSettingsSchema.partial({
  maxSlots: true,
});

export type TaskBenchSettingsChange = z.infer<
  typeof taskBenchSettingsChangeSchema
>;
