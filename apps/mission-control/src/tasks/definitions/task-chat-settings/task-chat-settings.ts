import {
  knownTaskEffortLevels,
  taskEffortSchema,
  taskModelSchema,
} from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

/** What a chat asks Claude Code for. */
export const taskChatSettingsFields = {
  model: taskModelSchema
    .nullable()
    .describe(
      "The model chosen for the chat, or `null` for Claude Code's default.",
    ),
  effort: taskEffortSchema
    .nullable()
    .describe(
      "The effort level chosen for the chat, or `null` for Claude Code's default.",
    ),
};

/**
 * The model and effort as a task holds them. A value its schema refuses reads as `null`, Claude
 * Code's default, so one bad row does not fail every claim of its chat.
 */
export const storedTaskChatSettingsSchema = z.object({
  model: taskChatSettingsFields.model.catch(null),
  effort: taskChatSettingsFields.effort.catch(null),
});

/**
 * The change of model and effort a person sends with a chat message. A field left out changes
 * nothing, and `null` goes back to Claude Code's default, as does the model id `default`.
 */
export const chatMessageSettingsSchema = z.object({
  model: taskModelSchema
    .transform((model) => (model === 'default' ? null : model))
    .nullable()
    .optional()
    .describe(
      "The model to use from this message on. `null` or `default` goes back to Claude Code's default; leaving it out changes nothing.",
    ),
  effort: z
    .enum(knownTaskEffortLevels)
    .nullable()
    .optional()
    .describe(
      "The effort level to use from this message on. `null` goes back to Claude Code's default; leaving it out changes nothing.",
    ),
});

export type ChatMessageSettings = z.infer<typeof chatMessageSettingsSchema>;

const heldChatMessageSettingsFields = {
  model: taskChatSettingsFields.model.optional(),
  effort: taskChatSettingsFields.effort.optional(),
};

/** The change a chat message holds, as its bench is told it. A field left out changes nothing. */
export const heldChatMessageSettingsSchema = z.object(
  heldChatMessageSettingsFields,
);

export type HeldChatMessageSettings = z.infer<
  typeof heldChatMessageSettingsSchema
>;

/**
 * A message's change as it is stored. A value its schema refuses reads as left out, so it changes
 * nothing, and one bad row does not fail every fetch of its chat.
 */
export const storedChatMessageSettingsSchema = z
  .object({
    model: heldChatMessageSettingsFields.model.catch(undefined),
    effort: heldChatMessageSettingsFields.effort.catch(undefined),
  })
  .nullable()
  .catch(null);
