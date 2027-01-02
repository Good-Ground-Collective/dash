import { z } from 'zod';

import { runnerConfig } from '#src/run/definitions/config/runner-config.ts';
import { TrackedChatSettings } from '#src/run/services/chat-settings/tracked-chat-settings.ts';
import { ScriptedQuery } from '#src/run/services/task-run/__tests__/support/scripted-query.ts';
import type { SettingsCall } from '#src/run/services/task-run/__tests__/support/scripted-query.ts';

const attachedSettingsPropsSchema = z.object({
  start: z
    .custom<ConstructorParameters<typeof TrackedChatSettings>[0]['start']>()
    .default({})
    .describe('What the chat starts or resumes with.'),
  onSettings: z
    .custom<(call: SettingsCall) => Promise<void>>()
    .optional()
    .describe('How the session answers a change.'),
});

/** Settings for one chat, with what they report and what they ask of a scripted session. */
export class AttachedSettings {
  readonly diagnostics: string[] = [];
  readonly settings: TrackedChatSettings;
  private readonly query: ScriptedQuery;

  constructor(props: z.input<typeof attachedSettingsPropsSchema> = {}) {
    const { start, onSettings } = attachedSettingsPropsSchema.parse(props);
    this.query = new ScriptedQuery({ steps: [], onSettings });
    this.settings = new TrackedChatSettings({
      start,
      writer: { diagnostic: (text) => this.diagnostics.push(text) },
      timeoutMs: runnerConfig.chatSettingsTimeoutMs,
    });
  }

  get calls(): SettingsCall[] {
    return this.query.settingsCalls;
  }

  attach(): this {
    this.settings.attach(this.query.query({ prompt: '', options: {} }));
    return this;
  }
}
