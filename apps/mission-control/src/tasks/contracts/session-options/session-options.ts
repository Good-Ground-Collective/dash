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

/** A chat's stored report, as it is read back. */
export const chatSessionOptionsViewSchema = sessionOptionsSchema.extend({
  reportedAt: z.iso
    .datetime({ offset: true })
    .describe('When the bench sent this report.'),
});

export type ChatSessionOptionsView = z.infer<
  typeof chatSessionOptionsViewSchema
>;
