import { z } from 'zod';
import { taskSchema } from '#lib/api/tasks/task-contracts.ts';

const timestampSchema = z.iso.datetime({ offset: true });

export const transcriptRoleSchema = z.enum(['owner', 'agent', 'tool']);

export const transcriptEntrySchema = z.object({
  id: z.uuid(),
  seq: z
    .int()
    .describe('Orders the lines of one chat, owner and agent lines alike.'),
  role: transcriptRoleSchema,
  text: z
    .string()
    .describe("What was said. For a tool line, the tool's input."),
  toolName: z
    .string()
    .nullable()
    .describe('The tool a `tool` line is about, `null` for any other role.'),
  createdAt: timestampSchema,
});

export const transcriptPageSchema = z.object({
  entries: z.array(transcriptEntrySchema),
  nextAfterSeq: z
    .int()
    .nullable()
    .describe('Where the next page starts, `null` once the last line is in.'),
});

export const chatTaskSchema = taskSchema.extend({
  interruptRequestedAt: timestampSchema.nullable(),
  openQuestions: z
    .array(z.object({ questionId: z.string() }))
    .describe(
      "The questions the chat's agent is waiting on, which Needs you lists too.",
    ),
});

export type TranscriptRole = z.infer<typeof transcriptRoleSchema>;
export type TranscriptEntry = z.infer<typeof transcriptEntrySchema>;
export type TranscriptPage = z.infer<typeof transcriptPageSchema>;
export type ChatTask = z.infer<typeof chatTaskSchema>;
