import { z } from 'zod';

import { ClaudeSettingsConfig } from '#src/config/claude-settings-config.js';
import { HooksConfig } from '#src/config/hooks-config.js';
import type { HookCall } from '#src/contracts/hook-call.js';
import { hookInputSchema } from '#src/contracts/hook-input.js';
import { jsonLineSchema } from '#src/contracts/json-line.js';
import { DashToolNames } from '#src/services/dash-tool-call/dash-tool-names.js';
import { EnabledPluginReader } from '#src/services/enabled-plugin/enabled-plugin-reader.js';
import { FileHookLog, type HookLog } from '#src/services/hook-log/hook-log.js';
import { MissionMemoryNote } from '#src/services/mission-memory/mission-memory-note.js';
import {
  FileSessionMissionNotes,
  type SessionMissionNotes,
} from '#src/services/mission-memory/session-mission-notes.js';

const sessionStartNotePropsSchema = z.object({
  config: z.instanceof(HooksConfig),
  settings: z.instanceof(ClaudeSettingsConfig),
  log: z.custom<HookLog>().optional(),
  missionNotes: z.custom<SessionMissionNotes>().optional(),
});

export type SessionStartNoteProps = z.input<typeof sessionStartNotePropsSchema>;

const hookStdinSchema = jsonLineSchema.pipe(hookInputSchema);

/** What the hook prints so Claude Code adds a note to the session's context. */
export interface SessionStartOutput {
  hookSpecificOutput: {
    hookEventName: 'SessionStart';
    additionalContext: string;
  };
}

/**
 * The note a Claude Code session gets about the Dash tools each time it starts: at launch, on
 * resume, after `/clear` and after compaction. It is worded for tools that may not be connected
 * yet, and says when to ask in Dash by the same rule that decides when a question is turned away from
 * the terminal. When the flight-rules plugin is enabled it adds a line about that. When the session
 * runs a mission it adds the mission's notes from the bench's local copy, within the size Claude
 * Code accepts for the whole note. It never rejects: a failure is written to `hooks.log` and the
 * session starts without a note, or without the mission's notes if only they failed.
 */
export class SessionStartNote {
  private readonly plugins: EnabledPluginReader;
  private readonly log: HookLog;
  private readonly missionNotes: SessionMissionNotes;

  constructor(props: SessionStartNoteProps) {
    const valid = sessionStartNotePropsSchema.parse(props);

    this.log = valid.log ?? new FileHookLog({ logPath: valid.config.logPath });
    this.plugins = new EnabledPluginReader({
      settings: valid.settings,
      log: this.log,
    });
    this.missionNotes =
      valid.missionNotes ??
      new FileSessionMissionNotes({ config: valid.config, log: this.log });
  }

  /**
   * The note to print for this invocation, or `undefined` for anything but a Claude Code
   * `SessionStart`.
   */
  async output(invocation: HookCall): Promise<SessionStartOutput | undefined> {
    if (
      invocation.command !== 'session-start' ||
      invocation.harness !== 'claude-code'
    ) {
      return undefined;
    }

    try {
      const input = hookStdinSchema.safeParse(invocation.stdin.trim());
      const flightRules = await this.plugins.isEnabled({
        name: 'flight-rules',
        workingDirectory: input.success ? input.data.cwd : undefined,
      });

      const toolNote = SessionStartNote.text({ flightRules });
      const missionNote = input.success
        ? await this.missionText({
            sessionId: input.data.sessionId,
            cwd: input.data.cwd,
            budget: MissionMemoryNote.CONTEXT_LIMIT - toolNote.length - 2,
          })
        : undefined;

      return {
        hookSpecificOutput: {
          hookEventName: 'SessionStart',
          additionalContext:
            missionNote === undefined
              ? toolNote
              : `${toolNote}\n\n${missionNote}`,
        },
      };
    } catch (cause) {
      this.log.failure({ event: 'session-start-note', cause, now: new Date() });
      return undefined;
    }
  }

  /**
   * The mission's notes, or `undefined` when the session runs no mission or they cannot be read;
   * the latter is logged.
   */
  private async missionText(props: {
    sessionId: string;
    cwd: string | undefined;
    budget: number;
  }): Promise<string | undefined> {
    try {
      const lookup = await this.missionNotes.find(props);

      return MissionMemoryNote.of({ lookup, budget: props.budget });
    } catch (cause) {
      this.log.failure({ event: 'session-start-note', cause, now: new Date() });
      return undefined;
    }
  }

  private static text(props: { flightRules: boolean }): string {
    const ask = DashToolNames.ASK_HUMAN;
    const answer = DashToolNames.GET_ANSWER;

    return [
      `If the Dash tools are available, ${ask} sends a question to the owner in Dash and returns a questionId straight away, and ${answer} reads the reply. Use them rather than AskUserQuestion while a mission is running, in an orchestrator session, or while the owner is away. In any other session the terminal question dialog is the right place.`,
      ...(props.flightRules
        ? [
            `The flight-rules plugin is enabled, so this includes its missions: if the Dash tools are available, ask a mission's questions with ${ask} as they come up.`,
          ]
        : []),
    ].join('\n');
  }
}
