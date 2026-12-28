import { knownTaskNetworkModes } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

const timestampSchema = z.iso.datetime({ offset: true });

export const taskStateSchema = z.enum([
  'queued',
  'running',
  'waiting_on_you',
  'resumable',
  'done',
  'failed',
  'cancelled',
]);

export const threadStatusSchema = z.enum(['open', 'answered']);

export const threadSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  status: threadStatusSchema,
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
  answeredAt: timestampSchema.nullable(),
});

export const taskNetworkSchema = z
  .enum(knownTaskNetworkModes)
  .default('internet')
  .catch('internet')
  .describe(
    'What the task may reach. Absent from a Mission Control that predates it, which reads as `internet`, as a value this web does not know does.',
  );

export const taskSchema = z.object({
  id: z.uuid(),
  threadId: z.uuid(),
  benchId: z.uuid().nullable().describe('`null` once the bench was removed.'),
  benchName: z.string(),
  waitingForBench: z
    .boolean()
    .default(false)
    .describe(
      'Whether a queued task is waiting because its bench cannot run it yet. Absent from a Mission Control that predates agent tasks, which reads as false.',
    ),
  waitingFor: z
    .enum(['claude_token'])
    .nullish()
    .catch(null)
    .describe(
      'What a queued task waits for besides its bench: `claude_token` when the person who started it has no usable Claude token. `null` when nothing, and absent from a Mission Control that predates token waits. A wait this web does not know reads as `null`.',
    ),
  kind: z
    .string()
    .default('research')
    .describe(
      'What the task is: `research`, `chat`, or a newer kind. A daemon that predates kinds sends none, which reads as research.',
    ),
  question: z.string(),
  state: taskStateSchema,
  failureReason: z.string().nullable(),
  failureMessage: z.string().nullable(),
  questionId: z
    .string()
    .nullable()
    .describe('The permission question a task that waits on you is held on.'),
  queuedAt: timestampSchema,
  startedAt: timestampSchema.nullable(),
  endedAt: timestampSchema.nullable(),
  cancelRequestedAt: timestampSchema.nullable(),
  resultArtifactId: z.string().nullable(),
  costUsd: z.number().nullable(),
  network: taskNetworkSchema,
});

export const threadSummarySchema = threadSchema.extend({
  latestTask: taskSchema.nullable(),
});

export const threadListSchema = z.object({
  threads: z.array(threadSummarySchema),
});

export const threadDetailSchema = z.object({
  thread: threadSchema,
  tasks: z.array(taskSchema),
});

export const createdTaskSchema = z.object({
  thread: threadSchema,
  task: taskSchema,
});

export const taskBenchLimitsSchema = z.object({
  taskTimeLimitMinutes: z.number().int(),
  chatSilenceLimitMinutes: z.number().int(),
  chatIdleTimeoutMinutes: z.number().int(),
});

/** The minutes each bench limit accepts, as Mission Control enforces them. */
export const taskBenchLimitRanges = {
  taskTimeLimitMinutes: { min: 5, max: 480 },
  chatSilenceLimitMinutes: { min: 5, max: 480 },
  chatIdleTimeoutMinutes: { min: 1, max: 120 },
} as const satisfies Record<
  keyof z.infer<typeof taskBenchLimitsSchema>,
  { min: number; max: number }
>;

/**
 * The slots a bench may be given, as Mission Control enforces them, and how many it has
 * unasked.
 */
export const taskBenchSlotRange = { min: 1, max: 32, default: 2 } as const;

export const taskBenchLimitsEntrySchema = taskBenchLimitsSchema.extend({
  benchId: z.uuid(),
});

export const taskBenchSettingsEntrySchema = taskBenchLimitsEntrySchema.extend({
  maxSlots: z
    .number()
    .int()
    .default(taskBenchSlotRange.default)
    .describe(
      'The slots the bench has: the default when its owner chose none. Absent from a Mission Control that predates slots.',
    ),
});

export const taskSettingsSchema = z.object({
  defaultBenchId: z.uuid().nullable(),
  benches: z.array(taskBenchSettingsEntrySchema).default([]),
});

export const taskBenchSchema = z.object({
  benchId: z.uuid(),
  name: z.string(),
  online: z.boolean(),
  allowed: z
    .boolean()
    .describe(
      'Whether the person may queue work to the bench: it holds `bench:tasks`, and is not someone else’s Personal bench.',
    ),
  refusalCode: z
    .string()
    .nullish()
    .describe(
      'Why the bench is not `allowed`, as the code Mission Control refuses work with. `null` when it is allowed, and absent from a Mission Control that predates it.',
    ),
  ready: z.boolean().describe('Whether the daemon says it can run tasks.'),
  reason: z.string().nullable(),
  chat: z
    .boolean()
    .default(false)
    .describe(
      'Whether the daemon says it runs chats. Absent from a Mission Control that predates chat, which reads as false.',
    ),
  slots: z
    .object({ capacity: z.number().int(), used: z.number().int() })
    .optional()
    .describe(
      "The bench's slots and how many its tasks take. Absent from a Mission Control that predates slots.",
    ),
});

export const taskBenchesSchema = z.object({
  benches: z.array(taskBenchSchema),
});

export const taskQuestionSchema = z
  .string()
  .trim()
  .min(1)
  .max(4000)
  .describe('What to research: 1 to 4,000 characters after trimming.');

export type TaskBenchLimits = z.infer<typeof taskBenchLimitsSchema>;
export type TaskBenchLimitsEntry = z.infer<typeof taskBenchLimitsEntrySchema>;
export type TaskBenchSettingsEntry = z.infer<
  typeof taskBenchSettingsEntrySchema
>;
/**
 * A bench's settings as saved: `maxSlots` left out keeps the slots chosen, `null` is the
 * default.
 */
export type TaskBenchSettingsChange = TaskBenchLimitsEntry & {
  maxSlots?: number | null;
};
export type TaskSettings = z.infer<typeof taskSettingsSchema>;
export type TaskState = z.infer<typeof taskStateSchema>;
export type ThreadStatus = z.infer<typeof threadStatusSchema>;
export type ResearchThread = z.infer<typeof threadSchema>;
export type ResearchTask = z.infer<typeof taskSchema>;
export type ThreadSummary = z.infer<typeof threadSummarySchema>;
export type ThreadDetail = z.infer<typeof threadDetailSchema>;
export type CreatedTask = z.infer<typeof createdTaskSchema>;
export type TaskBench = z.infer<typeof taskBenchSchema>;
