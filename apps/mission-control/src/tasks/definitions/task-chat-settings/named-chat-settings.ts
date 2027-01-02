import {
  type HeldChatMessageSettings,
  storedChatMessageSettingsSchema,
} from '#src/tasks/definitions/task-chat-settings/task-chat-settings.ts';

/** Which of the model and effort a message's settings change. */
export class NamedChatSettings {
  /** The fields the settings give a value, `null` included. One that a stored value's refusal left `undefined` is not among them. */
  static fields(settings: HeldChatMessageSettings | null): string[] {
    return Object.entries(storedChatMessageSettingsSchema.parse(settings) ?? {})
      .filter(([, value]) => value !== undefined)
      .map(([field]) => field);
  }
}
