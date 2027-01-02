import {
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
