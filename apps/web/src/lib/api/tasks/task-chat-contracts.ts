import { z } from 'zod';
import { taskSchema } from '#lib/api/tasks/task-contracts.ts';
import {
  questionAnswerEntrySchema,
  questionStatusSchema,
} from '#lib/questions/answering/question-answer-contracts.ts';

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
  imageIds: z
    .array(z.string())
    .describe('The images the owner attached, each the sha256 of its bytes.'),
  createdAt: timestampSchema,
  author: z
    .object({ userId: z.uuid(), name: z.string() })
    .nullable()
    .optional()
    .describe('Who wrote an `owner` line, when Mission Control knows.'),
  deliveredAt: timestampSchema
    .nullable()
    .default(null)
    .describe(
      'When the session took the owner message in, `null` while it waits and for any other line.',
    ),
});

export const transcriptPageSchema = z.object({
  entries: z.array(transcriptEntrySchema),
  nextAfterSeq: z
    .int()
    .nullable()
    .describe('Where the next page starts, `null` once the last line is in.'),
});

export const chatQuestionSchema = z.object({
  questionId: z.string(),
  askedAt: timestampSchema,
  status: questionStatusSchema,
  header: z.string(),
  text: z
    .string()
    .default('')
    .describe('What the first question asked says, as markdown.'),
  answer: z
    .array(questionAnswerEntrySchema)
    .nullable()
    .describe('What was chosen, `null` while open or when nobody answered.'),
});

export const chatTaskSchema = taskSchema.extend({
  interruptRequestedAt: timestampSchema.nullable(),
  imagesAvailable: z
    .boolean()
    .describe(
      'Whether images can be sent to the chat, which is when Mission Control has artifact storage.',
    ),
  openQuestions: z
    .array(z.object({ questionId: z.string() }))
    .describe(
      "The questions the chat's agent is waiting on, which Needs you lists too.",
    ),
  questions: z
    .array(chatQuestionSchema)
    .default([])
    .describe(
      "Every question the chat's agent asked, open and closed, oldest first.",
    ),
});

export const storedImageSchema = z.object({
  id: z.string().describe('What a message names to attach the image.'),
});

export type TranscriptRole = z.infer<typeof transcriptRoleSchema>;
export type TranscriptEntry = z.infer<typeof transcriptEntrySchema>;
export type TranscriptPage = z.infer<typeof transcriptPageSchema>;
export type StoredImage = z.infer<typeof storedImageSchema>;
export type ChatQuestion = z.infer<typeof chatQuestionSchema>;
export type ChatTask = z.infer<typeof chatTaskSchema>;
