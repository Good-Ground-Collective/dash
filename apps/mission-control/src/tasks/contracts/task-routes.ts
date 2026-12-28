import { z } from 'zod';

import {
  taskBenchMaxSlotsSchema,
  taskBenchSettingsChangeSchema,
  taskBenchSettingsSchema,
} from '#src/tasks/contracts/task.ts';
import { taskQuestionSchema } from '#src/tasks/contracts/task-question.ts';
import { taskNetworkSchema } from '#src/tasks/definitions/task-network/task-network.ts';
import {
  taskKindSchema,
  taskOriginSchema,
  taskStateSchema,
  threadScopeKindSchema,
  threadStatusSchema,
} from '#src/tasks/definitions/task-states/task-states.ts';

const timestampSchema = z.iso.datetime({ offset: true });

const taskAgentIdSchema = z
  .uuid()
  .nullish()
  .describe(
    "The agent profile to run the task as, or `null` to run it as whoever started the thread. When left out, a follow-up keeps the agent of the thread's latest task and a retry that of the task retried.",
  );

export const followUpTaskBodySchema = z.object({
  question: taskQuestionSchema.describe(
    'What to research: 1 to 4,000 characters after trimming.',
  ),
  benchId: z
    .uuid()
    .optional()
    .describe(
      "The bench to run it on, as its service account id. When left out: the agent's default bench, else the person's default bench.",
    ),
  agentId: taskAgentIdSchema,
});

export const createTaskBodySchema = followUpTaskBodySchema.extend({
  agentId: z
    .uuid()
    .optional()
    .describe('The agent profile to run the task as.'),
  network: taskNetworkSchema
    .optional()
    .describe(
      'What the task may reach: `local` opens its bench and the local network. When left out: `internet`, the internet alone.',
    ),
  kind: taskKindSchema
    .default('research')
    .describe(
      '`research` queues a question for a bench to answer alone. `chat` starts a conversation whose first message is `question`, on a bench whose daemon reports chat.',
    ),
  objectiveId: z
    .string()
    .min(1)
    .max(200)
    .optional()
    .describe(
      'An initiative or epic to link the research to, as `GET /objectives` names it. Mission Control resolves its links and repository.',
    ),
});

export type CreateTaskBody = z.infer<typeof createTaskBodySchema>;

export const threadParamsSchema = z.object({ threadId: z.uuid() });

export const taskParamsSchema = z.object({ taskId: z.uuid() });

export const objectiveTasksParamsSchema = z.object({
  id: z.string().min(1).max(200),
});

export const threadListQuerySchema = z.object({
  status: threadStatusSchema.optional(),
});

export const threadSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  status: threadStatusSchema,
  scopeKind: threadScopeKindSchema.nullable(),
  scopeId: z.string().nullable(),
  ticketRef: z.string().nullable(),
  repository: z.string().nullable(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
  answeredAt: timestampSchema.nullable(),
});

export type ThreadView = z.infer<typeof threadSchema>;

export const taskViewSchema = z.object({
  id: z.uuid(),
  threadId: z.uuid(),
  parentTaskId: z.uuid().nullable(),
  origin: taskOriginSchema,
  benchId: z.uuid().nullable(),
  benchName: z.string(),
  agentId: z.uuid().nullable(),
  agentName: z.string().nullable(),
  waitingForBench: z
    .boolean()
    .describe(
      "Whether a queued task is waiting because its bench's daemon does not report in its latest `bench.info` that it can run it: agents for an agent task, personal work for a task with no agent, and also chats for a chat. Also true for a mission that runs on the host while its bench does not report that it is a Mac.",
    ),
  waitingFor: z
    .enum(['claude_token'])
    .nullable()
    .describe(
      'What a queued task waits for besides its bench: `claude_token` when the person who started it has no usable Claude token, lent to its agent or, for a task with no agent, their own, else `null`.',
    ),
  kind: z.string(),
  question: z.string(),
  repository: z.string().nullable(),
  state: taskStateSchema,
  failureReason: z.string().nullable(),
  failureMessage: z.string().nullable(),
  questionId: z
    .string()
    .nullable()
    .describe('The open permission question a waiting task is held on.'),
  queuedAt: timestampSchema,
  startedAt: timestampSchema.nullable(),
  endedAt: timestampSchema.nullable(),
  cancelRequestedAt: timestampSchema.nullable(),
  pauseRequestedAt: timestampSchema
    .nullable()
    .describe(
      'When the mission was asked to pause and its bench has not heard yet, or `null`.',
    ),
  pausedAt: timestampSchema
    .nullable()
    .describe('When the mission was paused, or `null` while it is not.'),
  stopRequestedAt: timestampSchema
    .nullable()
    .describe('When the mission was asked to stop, or `null`.'),
  resultArtifactId: z.string().nullable(),
  resultArtifactVersion: z.int().nullable(),
  answer: z.string().nullable(),
  costUsd: z.number().nullable(),
  numTurns: z.int().nullable(),
  missionObjectiveId: z
    .string()
    .nullable()
    .describe('The objective the chat runs a mission on, or `null`.'),
  network: taskNetworkSchema.describe(
    'What the task may reach: `local` for its bench and the local network as well as the internet.',
  ),
});

export type TaskView = z.infer<typeof taskViewSchema>;

export const createdTaskSchema = z.object({
  thread: threadSchema,
  task: taskViewSchema,
});

export const threadSummarySchema = threadSchema.extend({
  latestTask: taskViewSchema.nullable(),
});

export type ThreadSummaryView = z.infer<typeof threadSummarySchema>;

export const threadListSchema = z.object({
  threads: z.array(threadSummarySchema),
});

export const threadDetailSchema = z.object({
  thread: threadSchema,
  tasks: z.array(taskViewSchema),
});

export const retryTaskBodySchema = z
  .object({ benchId: z.uuid().optional(), agentId: taskAgentIdSchema })
  .nullish()
  .describe('Optional: a retry may be sent with no body at all.');

const taskBenchEntryIdSchema = z
  .uuid()
  .describe("The bench's service account id.");

export const taskBenchSettingsEntrySchema = taskBenchSettingsSchema.extend({
  benchId: taskBenchEntryIdSchema,
  maxSlots: taskBenchMaxSlotsSchema.describe(
    'How many slots the bench has for the tasks it holds: the default when none was chosen.',
  ),
});

export const taskBenchSettingsChangeEntrySchema =
  taskBenchSettingsChangeSchema.extend({
    benchId: taskBenchEntryIdSchema,
    maxSlots: taskBenchMaxSlotsSchema
      .nullish()
      .describe(
        "The bench's slots. `null` returns it to the default, and left out it keeps what was chosen.",
      ),
  });

export type TaskBenchSettingsChangeEntry = z.infer<
  typeof taskBenchSettingsChangeEntrySchema
>;

export const taskSettingsSchema = z.object({
  defaultBenchId: z.uuid().nullable(),
  benches: z
    .array(taskBenchSettingsEntrySchema)
    .describe(
      'Each bench of the workspace with its task limits in minutes and its slots: the defaults for a bench nothing was chosen for.',
    ),
});

export type TaskSettingsView = z.infer<typeof taskSettingsSchema>;

export const saveTaskSettingsBodySchema = z.object({
  defaultBenchId: z.uuid().nullable(),
  benches: z
    .array(taskBenchSettingsChangeEntrySchema)
    .optional()
    .describe(
      'Settings to save, for the benches named. A bench left out keeps its settings.',
    ),
});

export const taskBenchSchema = z.object({
  benchId: z.uuid().describe("The bench's service account id."),
  name: z.string(),
  online: z
    .boolean()
    .describe('Whether Mission Control heard from the bench recently.'),
  allowed: z
    .boolean()
    .describe(
      'Whether the person may queue work to the bench: it holds `bench:tasks`, and is not someone else’s Personal bench.',
    ),
  refusalCode: z
    .enum(['TASK_BENCH_PERSONAL', 'TASK_BENCH_NOT_PAIRED'])
    .nullable()
    .describe(
      'Why the bench is not `allowed`, as the code queuing work to it is refused with, or `null` when it is. `TASK_BENCH_PERSONAL` when both apply.',
    ),
  ready: z
    .boolean()
    .describe("Whether the bench's daemon says it can run tasks."),
  reason: z
    .string()
    .nullable()
    .describe(
      'Why the bench cannot run the person’s tasks, when it cannot. A colleague’s Personal bench says so here, whatever its daemon reports.',
    ),
  chat: z
    .boolean()
    .describe(
      "Whether the bench's daemon says in its `bench.info` that it runs chats. A chat is offered only to a bench that does.",
    ),
  slots: z
    .object({ capacity: z.int(), used: z.int() })
    .describe("The bench's slots, and how many the tasks it holds take."),
});

export type TaskBenchView = z.infer<typeof taskBenchSchema>;

export const taskBenchesSchema = z.object({
  benches: z.array(taskBenchSchema),
});
