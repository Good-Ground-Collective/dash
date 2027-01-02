import {
  taskEffortSchema,
  taskModelSchema,
} from '@good-ground-collective/agentic-communication-standards';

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
