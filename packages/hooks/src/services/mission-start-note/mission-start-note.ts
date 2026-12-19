import { homedir } from 'node:os';

import { z } from 'zod';

import { HooksConfig } from '#src/config/hooks-config.js';
import type { HookCall } from '#src/contracts/hook-call.js';
import { hookInputSchema } from '#src/contracts/hook-input.js';
import { jsonLineSchema } from '#src/contracts/json-line.js';
import { FileHookLog, type HookLog } from '#src/services/hook-log/hook-log.js';
import { MailboxChanges } from '#src/services/mailbox-changes/mailbox-changes.js';
import { MissionMemoryNote } from '#src/services/mission-memory/mission-memory-note.js';
import type { MissionNotesLookup } from '#src/services/mission-memory/mission-notes-lookup.js';
import {
  FileSessionMissionNotes,
  type SessionMissionNotes,
} from '#src/services/mission-memory/session-mission-notes.js';
import { MissionCommand } from '#src/services/mission-scope/mission-command.js';

const missionStartNotePropsSchema = z.object({
  config: z.instanceof(HooksConfig),
  log: z.custom<HookLog>().optional(),
  missionNotes: z.custom<SessionMissionNotes>().optional(),
  waitMs: z.number().int().nonnegative().default(3_000),
});

export type MissionStartNoteProps = z.input<typeof missionStartNotePropsSchema>;

const recheckMs = 250;

const hookStdinSchema = jsonLineSchema.pipe(hookInputSchema);

/** What the hook prints so Claude Code adds the mission's notes to the context of the turn. */
export interface MissionStartOutput {
  hookSpecificOutput: {
    hookEventName: 'PostToolUse';
    additionalContext: string;
  };
}

/**
 * The mission's notes for a session that has just run `flight-rules mission start`. The mission
 * record and the bench's copy arrive a moment after the command, so it waits for them, up to
 * `waitMs`, and then says the notes are not loaded yet if the copy has not come. Any other
 * command, a failed start or a subagent's call gets nothing. It never rejects: a failure is
 * written to `hooks.log` and nothing is added.
 */
export class MissionStartNote {
  private readonly config: HooksConfig;
  private readonly log: HookLog;
  private readonly missionNotes: SessionMissionNotes;
  private readonly waitMs: number;

  constructor(props: MissionStartNoteProps) {
    const valid = missionStartNotePropsSchema.parse(props);

    this.config = valid.config;
    this.log = valid.log ?? new FileHookLog({ logPath: valid.config.logPath });
    this.missionNotes =
      valid.missionNotes ??
      new FileSessionMissionNotes({ config: valid.config, log: this.log });
    this.waitMs = valid.waitMs;
  }

  /**
   * The context to print for this invocation, or `undefined` when it is not a mission start or the
   * session turns out to run no mission.
   */
  async output(invocation: HookCall): Promise<MissionStartOutput | undefined> {
    if (
      invocation.command !== 'mission-memory' ||
      invocation.harness !== 'claude-code'
    ) {
      return undefined;
    }

    try {
      const input = hookStdinSchema.safeParse(invocation.stdin.trim());

      if (!input.success || !MissionStartNote.startedMission(input.data)) {
        return undefined;
      }

      const lookup = await this.waitForNotes({
        sessionId: input.data.sessionId,
        cwd: input.data.cwd,
      });
      const text = MissionMemoryNote.of({
        lookup,
        budget: MissionMemoryNote.CONTEXT_LIMIT,
      });

      return text === undefined
        ? undefined
        : {
            hookSpecificOutput: {
              hookEventName: 'PostToolUse',
              additionalContext: text,
            },
          };
    } catch (cause) {
      this.log.failure({ event: 'mission-memory', cause, now: new Date() });
      return undefined;
    }
  }

  /**
   * Looks again at each change under the state folder, and every few moments for what flight-rules
   * writes elsewhere, until the copy is there or the wait is over.
   */
  private async waitForNotes(props: {
    sessionId: string;
    cwd: string | undefined;
  }): Promise<MissionNotesLookup> {
    const changes = new MailboxChanges(this.config.stateDirectory);
    const until = Date.now() + this.waitMs;

    try {
      for (;;) {
        const lookup = await this.missionNotes.find(props);
        const left = until - Date.now();

        if (
          lookup.status === 'found' ||
          lookup.status === 'no-bench' ||
          left <= 0
        ) {
          return lookup;
        }

        await changes.next({
          withinMs: Math.min(recheckMs, left),
          signal: undefined,
        });
      }
    } finally {
      changes.close();
    }
  }

  private static startedMission(input: {
    toolName: string | undefined;
    toolCommand: string | undefined;
    toolFailed: boolean;
    agentId: string | undefined;
    cwd: string | undefined;
  }): boolean {
    if (
      input.toolName !== 'Bash' ||
      input.toolFailed ||
      input.agentId !== undefined
    ) {
      return false;
    }

    return (
      MissionCommand.parse(input.toolCommand, {
        cwd: input.cwd ?? '',
        home: homedir(),
      })?.verb === 'start'
    );
  }
}
