import { z } from 'zod';

import {
  taskStateSchema,
  threadStatusSchema,
} from '#src/tasks/definitions/task-states/task-states.ts';

/** Sent to the task's workspace when the task changes state, so an open page reads it again. It carries ids and the state only, never the question or the answer. */
export const taskUpdatedEventType = 'task.updated';

export const taskUpdatedEventSchema = z.object({
  taskId: z.uuid(),
  threadId: z.uuid(),
  state: taskStateSchema,
});

export type TaskUpdatedEvent = z.infer<typeof taskUpdatedEventSchema>;

/** Sent to the thread's workspace when the thread changes, so an open page reads the list again. It carries ids and the status only. */
export const taskThreadUpdatedEventType = 'task.thread-updated';

export const taskThreadUpdatedEventSchema = z.object({
  threadId: z.uuid(),
  status: threadStatusSchema,
  objectiveId: z
    .string()
    .nullable()
    .describe('The objective the thread is linked to, or `null` when none.'),
});

export type TaskThreadUpdatedEvent = z.infer<
  typeof taskThreadUpdatedEventSchema
>;

/** Sent to the chat's workspace when lines were added to its transcript, so an open page reads the newer lines. It carries ids and the newest line's number only, never the text. */
export const taskTranscriptUpdatedEventType = 'task.transcript-updated';

export const taskTranscriptUpdatedEventSchema = z.object({
  taskId: z.uuid(),
  threadId: z.uuid(),
  seq: z
    .int()
    .describe(
      'The number of the newest line stored, so a page knows where to read from.',
    ),
});

export type TaskTranscriptUpdatedEvent = z.infer<
  typeof taskTranscriptUpdatedEventSchema
>;

/**
 * Sent to the chat's workspace when its bench hands messages to the agent, so an open page reads
 * their delivery times. It carries ids and line numbers only.
 */
export const taskMessageDeliveredEventType = 'task.message-delivered';

export const taskMessageDeliveredEventSchema = z.object({
  taskId: z.uuid(),
  threadId: z.uuid(),
  seqs: z
    .array(z.int())
    .describe('The numbers of the owner lines just delivered, ascending.'),
});

export type TaskMessageDeliveredEvent = z.infer<
  typeof taskMessageDeliveredEventSchema
>;

/**
 * Sent to the chat's workspace when a waiting message is edited, so an open page reads the line
 * again. It carries ids and the line's number only, never the text.
 */
export const taskMessageEditedEventType = 'task.message-edited';

export const taskMessageEditedEventSchema = z.object({
  taskId: z.uuid(),
  threadId: z.uuid(),
  seq: z.int().describe('The number of the edited owner line.'),
});

export type TaskMessageEditedEvent = z.infer<
  typeof taskMessageEditedEventSchema
>;

/** Sent to the chat's workspace when its bench reports the models and commands it can use, so an open page reads them again. It carries ids only. */
export const taskSessionOptionsUpdatedEventType =
  'task.session-options-updated';

export const taskSessionOptionsUpdatedEventSchema = z.object({
  taskId: z.uuid(),
  threadId: z.uuid(),
});

export type TaskSessionOptionsUpdatedEvent = z.infer<
  typeof taskSessionOptionsUpdatedEventSchema
>;

/** Sent to the chat's workspace as the agent writes, so the page shows text before the agent has finished it. The one task event that carries content: it goes to the workspace's members alone and is never stored, so a page that opens late reads the finished text from the transcript instead. */
export const taskTextDeltaEventType = 'task.text-delta';

export const taskTextDeltaEventSchema = z.object({
  taskId: z.uuid(),
  threadId: z.uuid(),
  text: z
    .string()
    .describe('The text the agent has written since the last delta.'),
});

export type TaskTextDeltaEvent = z.infer<typeof taskTextDeltaEventSchema>;
