import { z } from 'zod';

import { heldChatMessageSettingsSchema } from '#src/tasks/definitions/task-chat-settings/task-chat-settings.ts';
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
    .describe(
      'Orders the entries of one task, owner and bench lines alike. Assigned by Mission Control and unique within the task.',
    ),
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
  author: z
    .object({ userId: z.uuid(), name: z.string() })
    .nullable()
    .describe(
      'Who sent the message, or `null` for a line the bench sent and once their account is deleted.',
    ),
  sendNow: z
    .boolean()
    .nullable()
    .describe(
      'Whether the message was sent to be read at once, or `null` for a line that is not an owner message.',
    ),
  servedAt: z
    .date()
    .nullable()
    .describe(
      'When a bench first fetched the owner message, or `null` if none has yet, and for any line that is not an owner message.',
    ),
  ackedAt: z
    .date()
    .nullable()
    .describe(
      'When the bench handed the owner message to the agent, or `null` while it is pending, and for any line that is not an owner message.',
    ),
});

export type TranscriptEntry = z.infer<typeof transcriptEntrySchema>;

/** What a bench sends for one finished line of the transcript. */
export const newTranscriptEntrySchema = z
  .object({
    seq: z
      .int()
      .min(1)
      .describe(
        "The bench's own number for the line, unique within the task and the claim it is sent under. Mission Control gives the stored line its place in the transcript, so this number only identifies the line: sending the same number again under the same claim changes nothing, and a later claim of a resumed chat may number its lines from 1 again.",
      ),
    role: z
      .enum(['agent', 'tool'])
      .describe('A person speaks through the messages route, never here.'),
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
  authorUserId: z
    .uuid()
    .nullable()
    .describe('Who sent it, or `null` once their account is deleted.'),
  imageIds: z.array(z.string()),
  createdAt: z.date(),
  sendNow: z.boolean(),
  settings: heldChatMessageSettingsSchema
    .nullable()
    .describe(
      'The change of model and effort sent with the message, or `null` for none.',
    ),
  servedAt: z.date().nullable(),
  ackedAt: z.date().nullable(),
});

export type ChatMessage = z.infer<typeof chatMessageSchema>;

/** Which waiting messages a bench asks for: only the ones to be read at once, or every one. */
export const chatMessageTakeSchema = z.enum(['urgent', 'all']);

export type ChatMessageTake = z.infer<typeof chatMessageTakeSchema>;
