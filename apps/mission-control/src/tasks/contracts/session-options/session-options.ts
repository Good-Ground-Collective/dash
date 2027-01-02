import {
  taskEffortSchema,
  taskModelSchema,
  taskOpenStringMax,
} from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import {
  sessionAliasesMax,
  sessionArgumentHintMax,
  sessionCommandsMax,
  sessionDescriptionMax,
  sessionEffortLevelsMax,
  sessionModelIdMax,
  sessionModelsMax,
  sessionNameMax,
} from '#src/tasks/definitions/session-options/session-option-limits.ts';

/** A reported text without what the database cannot hold: a NUL character is dropped, and half of a surrogate pair becomes U+FFFD. */
const reportedTextSchema = z
  .string()
  .overwrite((text) => text.toWellFormed().replaceAll('\u0000', ''));

const reportedNameSchema = reportedTextSchema.min(1).max(sessionNameMax);

const reportedModelIdSchema = reportedTextSchema.min(1).max(sessionModelIdMax);

export const sessionModelSchema = z.object({
  id: z
    .string()
    .min(1)
    .max(sessionModelIdMax)
    .describe(
      'The name a chat asks for the model by: 1 to 256 characters. A model whose id a chat cannot ask for is dropped.',
    ),
  resolvedModel: reportedModelIdSchema
    .optional()
    .describe(
      'The full id of the model that `id` runs: 1 to 256 characters. Absent when Claude Code gave none.',
    ),
  name: reportedTextSchema
    .max(sessionNameMax)
    .describe('What a person reads, or empty. At most 200 characters.'),
  effortLevels: z
    .array(reportedTextSchema.max(taskOpenStringMax))
    .max(sessionEffortLevelsMax)
    .overwrite((levels) =>
      levels.filter((level) => taskEffortSchema.safeParse(level).success),
    )
    .default([])
    .describe(
      'The effort levels the model takes, known or newer. At most 20, and empty when it takes none. A level with no text left once cleaned is dropped.',
    ),
});

export const sessionCommandSchema = z.object({
  name: reportedNameSchema.describe(
    'The command without its leading slash: 1 to 200 characters.',
  ),
  description: reportedTextSchema
    .max(sessionDescriptionMax)
    .describe('What the command does. At most 2,000 characters.'),
  argumentHint: reportedTextSchema
    .max(sessionArgumentHintMax)
    .describe(
      'What to type after the command, or empty. At most 500 characters.',
    ),
  aliases: z
    .array(reportedNameSchema)
    .max(sessionAliasesMax)
    .default([])
    .describe('Other names of the command. At most 20.'),
});

/** What a chat's running session says can be used in it. */
export const sessionOptionsSchema = z.object({
  models: z
    .array(sessionModelSchema)
    .max(sessionModelsMax)
    .overwrite((models) =>
      models.filter((model) => taskModelSchema.safeParse(model.id).success),
    )
    .describe(
      'At most 100. A model whose `id` is not letters, digits and `. _ : / @ [ ] -`, starting with a letter or a digit, is dropped, since a chat could not ask for it.',
    ),
  commands: z
    .array(sessionCommandSchema)
    .max(sessionCommandsMax)
    .overwrite((commands) =>
      commands.filter(
        (command, index) =>
          commands.findIndex((other) => other.name === command.name) === index,
      ),
    )
    .describe(
      'At most 1,000. Of the commands that share a name, the first is kept and the others are dropped.',
    ),
  currentModel: reportedModelIdSchema
    .nullable()
    .describe(
      'The model the session is using: 1 to 256 characters, or `null` when the bench does not know it. It matches the `resolvedModel` of a model, not its `id`, and need not match any.',
    ),
});

export type SessionOptions = z.infer<typeof sessionOptionsSchema>;

const comparableChat =
  'A comparable chat is one of the same workspace and bench, with the same agent or, when this chat has none, also with none and with the same starter. No chat is comparable once the bench of this one was removed.';

/**
 * A reported model as it is read back. A stored report is answered as it is, so these carry none of
 * the limits or the cleaning of a new one.
 */
const sessionModelViewSchema = z.object({
  id: z.string().describe('The name a chat asks for the model by.'),
  resolvedModel: z
    .string()
    .optional()
    .describe(
      'The full id of the model that `id` runs. Absent when Claude Code gave none.',
    ),
  name: z.string().describe('What a person reads, or empty.'),
  effortLevels: z
    .array(z.string())
    .describe(
      'The effort levels the model takes, known or newer, and empty when it takes none.',
    ),
} satisfies Record<keyof z.infer<typeof sessionModelSchema>, z.ZodType>);

/** A reported command as it is read back, with none of the limits or the cleaning of a new one. */
const sessionCommandViewSchema = z.object({
  name: z.string().describe('The command without its leading slash.'),
  description: z.string().describe('What the command does.'),
  argumentHint: z
    .string()
    .describe('What to type after the command, or empty.'),
  aliases: z.array(z.string()).describe('Other names of the command.'),
} satisfies Record<keyof z.infer<typeof sessionCommandSchema>, z.ZodType>);

/** The fields of the models a chat offers, and of the one its own session is using. */
export const chatModelsFields = {
  models: z
    .array(sessionModelViewSchema)
    .describe(
      `The models the chat's own session reported. When it has reported nothing, those of the newest report of a comparable chat in the same repository, or else of one in any repository. ${comparableChat} Empty when there is no such report, and for a task that is not a chat.`,
    ),
  currentModel: z
    .string()
    .nullable()
    .describe(
      "The model the chat's session reported it is using, or `null` when the chat itself has not reported one. It matches the `resolvedModel` of a model, not its `id`, and need not match any.",
    ),
};

const chatModelsSchema = z.object(chatModelsFields);

export type ChatModels = z.infer<typeof chatModelsSchema>;

/** The commands a chat offers. */
export const chatCommandsSchema = z.object({
  commands: z
    .array(sessionCommandViewSchema)
    .describe(
      `The commands the chat's own session reported. When it has reported nothing, those of the newest report of a comparable chat in the same repository. ${comparableChat} Empty when there is no such report, and for a task that is not a chat.`,
    ),
});
