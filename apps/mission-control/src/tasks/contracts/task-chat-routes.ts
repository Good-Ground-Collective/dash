import { z } from 'zod';

import { agentQuestionStatuses } from '#src/questions/definitions/agent-question-status/agent-question-status.ts';
import {
  chatModelsFields,
  sessionOptionsSchema,
} from '#src/tasks/contracts/session-options/session-options.ts';
import { missionRunControlSchema } from '#src/tasks/contracts/task-mission.ts';
import {
  taskParamsSchema,
  taskViewSchema,
} from '#src/tasks/contracts/task-routes.ts';
import {
  chatMessageSettingsSchema,
  heldChatMessageSettingsSchema,
  taskChatSettingsFields,
} from '#src/tasks/definitions/task-chat-settings/task-chat-settings.ts';
import {
  transcriptBatchMax,
  transcriptPageMax,
  transcriptRoleSchema,
  transcriptTextMax,
} from '#src/tasks/definitions/task-transcript/task-transcript.ts';
import {
  chatMessageTakeSchema,
  newTranscriptEntrySchema,
} from '#src/tasks/contracts/task-transcript.ts';

const timestampSchema = z.iso.datetime({ offset: true });

export const chatMessageBodySchema = z.object({
  text: z
    .string()
    .trim()
    .min(1)
    .max(transcriptTextMax)
    .describe('What the person says: 1 to 65,536 characters after trimming.'),
  imageIds: z
    .array(z.string().min(1).max(200))
    .default([])
    .describe(
      'Images attached to the message, as `PUT /api/tasks/:taskId/images/:sha256` answered their ids. At most 4, each uploaded for this chat, or the message is refused with 422.',
    ),
  sendNow: z
    .boolean()
    .default(false)
    .describe(
      'Asks the agent to read the message at once, not after its current step.',
    ),
  settings: chatMessageSettingsSchema
    .optional()
    .describe(
      "A change of the chat's model and effort that travels with this message. When it names a model or an effort, it is refused with 422 if the chat's bench does not take settings.",
    ),
});

export const chatMessageEditBodySchema = chatMessageBodySchema
  .pick({ text: true, sendNow: true })
  .describe(
    'The new text of a message no bench has fetched. `sendNow` also has it read at once; leaving it out changes nothing about when it is read.',
  );

export const chatMessageParamsSchema = taskParamsSchema.extend({
  seq: z.coerce
    .number()
    .int()
    .min(1)
    .max(2_147_483_647)
    .describe("The number of the owner's line in the transcript."),
});

export const transcriptQuerySchema = z.object({
  afterSeq: z.coerce
    .number()
    .int()
    .min(0)
    .default(0)
    .describe(
      'Reads the lines numbered after this one. 0 reads from the start.',
    ),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(transcriptPageMax)
    .default(transcriptPageMax)
    .describe('The most lines to answer.'),
});

export const transcriptEntryViewSchema = z.object({
  id: z.uuid(),
  seq: z.int(),
  role: transcriptRoleSchema,
  text: z.string(),
  toolName: z.string().nullable(),
  imageIds: z.array(z.string()),
  createdAt: timestampSchema,
  author: z
    .object({ userId: z.uuid(), name: z.string() })
    .nullable()
    .optional()
    .describe(
      'Who sent an `owner` line, or `null` for a line the bench sent and once their account is deleted.',
    ),
  sendNow: z
    .boolean()
    .nullable()
    .describe('`null` for a line that is not an owner message.'),
  servedAt: timestampSchema
    .nullable()
    .describe(
      'When a bench first fetched the owner message, or `null` if none has, and for any other line.',
    ),
  ackedAt: timestampSchema
    .nullable()
    .describe(
      'When the agent was handed the owner message; clients should read `deliveredAt`. An owner message is pending while this is `null`; it is always `null` for any other line.',
    ),
  deliveredAt: timestampSchema
    .nullable()
    .describe(
      'When the session took the owner message in, or `null` while it waits, and for any other line. It carries the same moment as `ackedAt` and is the field clients should read.',
    ),
});

export type TranscriptEntryView = z.infer<typeof transcriptEntryViewSchema>;

export const transcriptPageSchema = z.object({
  entries: z.array(transcriptEntryViewSchema),
  nextAfterSeq: z
    .int()
    .nullable()
    .describe(
      'Where to read the next page from, or `null` when this page reached the last line.',
    ),
});

export const chatQuestionViewSchema = z.object({
  questionId: z.uuid(),
  needsYouItemId: z.uuid().nullable(),
  askedAt: timestampSchema,
  status: z.enum(agentQuestionStatuses),
  header: z.string().describe('The header of the first question asked.'),
  text: z.string().describe('What the first question asked says, as markdown.'),
  closedAt: timestampSchema
    .nullable()
    .describe(
      '`null` while the question is open, and while an answer given in Dash waits for the agent.',
    ),
  answer: z
    .array(
      z.object({
        selected: z.array(z.string()).describe('The labels chosen.'),
        other: z.string().optional().describe('Free text the person typed.'),
      }),
    )
    .nullable()
    .describe(
      'What was chosen, one entry per question, or `null` while open and when nobody answered or the answer is not known.',
    ),
});

export const chatTaskViewSchema = taskViewSchema.extend({
  interruptRequestedAt: timestampSchema.nullable(),
  imagesAvailable: z
    .boolean()
    .describe(
      'Whether images can be sent to the chat: true when artifact storage is configured. When false, the upload route answers 503.',
    ),
  ...taskChatSettingsFields,
  ...chatModelsFields,
  chatSettingsSupported: z
    .boolean()
    .describe(
      "Whether the chat's bench can run it with a chosen model and effort, as its latest `bench.info` says. `false` from a bench that does not say, and once the bench was removed.",
    ),
  openQuestions: z
    .array(
      z.object({
        questionId: z.uuid(),
        needsYouItemId: z.uuid().nullable(),
      }),
    )
    .describe(
      "The open questions the chat's agent asked, so the page can show them beside the conversation.",
    ),
  questions: z
    .array(chatQuestionViewSchema)
    .describe(
      "Every question the chat's agent asked, open and closed, oldest first, so the page can show each where it was asked. At most 200, the newest ones.",
    ),
});

export type ChatTaskView = z.infer<typeof chatTaskViewSchema>;

export const benchChatMessagesQuerySchema = z.object({
  claimId: z.uuid().describe('The claim the bench was given for the task.'),
  take: chatMessageTakeSchema
    .default('all')
    .describe(
      '`urgent` answers only the messages sent to be read at once; `all` answers every waiting message.',
    ),
});

export const benchChatMessagesSchema = z.object({
  messages: z.array(
    z.object({
      id: z.uuid().describe('Names the message in the acknowledgement.'),
      seq: z
        .int()
        .describe("The number of the message's line in the transcript."),
      text: z.string(),
      imageIds: z.array(z.string()),
      createdAt: timestampSchema,
      sendNow: z.boolean().describe('Whether to read the message at once.'),
      settings: heldChatMessageSettingsSchema
        .optional()
        .describe(
          'The change of model and effort to apply with this message, left out when it has none.',
        ),
    }),
  ),
  interrupt: z
    .boolean()
    .describe(
      'True once after someone asked the chat to stop what it is doing.',
    ),
  control: missionRunControlSchema
    .nullable()
    .describe(
      'What was asked of a mission: to pause, resume or stop it, each told once, or `null` for nothing new. `stop` wins over the others.',
    ),
});

export const benchChatAckBodySchema = z.object({
  claimId: z.uuid(),
  messageIds: z
    .array(z.uuid())
    .min(1)
    .max(100)
    .describe('The messages the bench has handed to the agent.'),
});

export const benchChatTranscriptBodySchema = z.object({
  claimId: z.uuid(),
  entries: z.array(newTranscriptEntrySchema).min(1).max(transcriptBatchMax),
});

export const benchChatDeltaBodySchema = z.object({
  claimId: z.uuid(),
  text: z
    .string()
    .min(1)
    .max(transcriptTextMax)
    .describe('The text the agent wrote since the last delta.'),
});

export const benchChatSessionOptionsBodySchema = sessionOptionsSchema.extend({
  claimId: z.uuid(),
});
