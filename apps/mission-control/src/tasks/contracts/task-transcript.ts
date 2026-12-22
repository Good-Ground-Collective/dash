import { z } from 'zod';

import {
  transcriptRoleSchema,
  transcriptTextMax,
  transcriptToolInputMax,
} from '#src/tasks/definitions/task-transcript/task-transcript.ts';

export const transcriptEntrySchema = z.object({
  id: z.uuid(),
  taskId: z.uuid(),
  seq: z
    .int()
    .min(1)
    .describe('Orders the entries of one task. Unique within the task.'),
  role: transcriptRoleSchema,
  text: z
    .string()
    .describe("What was said. For a tool line, the tool's input."),
  toolName: z
    .string()
    .nullable()
    .describe('The tool a `tool` line is about, or `null` for any other role.'),
  imageIds: z.array(z.string()),
  createdAt: z.date(),
});

export type TranscriptEntry = z.infer<typeof transcriptEntrySchema>;

/** What a bench sends for one finished line of the transcript. */
export const newTranscriptEntrySchema = z
  .object({
    seq: z
      .int()
      .min(1)
      .describe(
        'Numbers the line within the task, after the last line the bench was told of. Sending the same number again changes nothing.',
      ),
    role: z
      .enum(['agent', 'tool'])
      .describe('The owner speaks through the messages route, never here.'),
    text: z.string().max(transcriptTextMax).describe('Up to 64 KiB.'),
    toolName: z.string().min(1).max(200).optional(),
  })
  .refine(
    (entry) =>
      entry.role !== 'tool' ||
      (entry.toolName !== undefined &&
        entry.text.length <= transcriptToolInputMax),
    {
      message:
        'A tool line names its tool and carries at most 16 KiB of input.',
    },
  );

export type NewTranscriptEntry = z.infer<typeof newTranscriptEntrySchema>;

export const chatMessageSchema = z.object({
  id: z.uuid(),
  taskId: z.uuid(),
  seq: z.int().min(1),
  text: z.string(),
  imageIds: z.array(z.string()),
  createdAt: z.date(),
  ackedAt: z.date().nullable(),
});

export type ChatMessage = z.infer<typeof chatMessageSchema>;
