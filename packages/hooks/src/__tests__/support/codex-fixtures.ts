import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { type HookCommand, hookCommands } from '#src/contracts/hook-event.js';
import type { RecordedPayload } from '#src/__tests__/support/recorded-payloads.js';

/** A payload exactly as Codex CLI 0.171 sent it, with the `dash-hooks` subcommand its event runs. */
export interface CodexPayload {
  command: HookCommand;
  payload: RecordedPayload;
}

export type CodexRun =
  | 'run1-subagent'
  | 'run2-request-user-input'
  | 'run3-permission-request'
  | 'run4-request-user-input-async';

/** The real hook payloads and rollout captured from `codex exec` runs, kept as recorded. */
export class CodexFixtures {
  static readonly DIRECTORY = fileURLToPath(
    new URL('../fixtures/codex/', import.meta.url),
  );

  /** A captured run's payloads in the order Codex sent them. */
  static run(name: CodexRun): CodexPayload[] {
    const directory = path.join(CodexFixtures.DIRECTORY, name);
    return readdirSync(directory)
      .sort()
      .map((file) => {
        // SAFETY: the files are payloads captured from Codex, which always carry `session_id` and `hook_event_name`.
        const payload = JSON.parse(
          readFileSync(path.join(directory, file), 'utf8'),
        ) as RecordedPayload & { hook_event_name: string };
        return { command: CodexFixtures.commandFor(payload), payload };
      });
  }

  static rolloutPath(): string {
    return path.join(CodexFixtures.DIRECTORY, 'rollout-excerpt.jsonl');
  }

  private static commandFor(payload: { hook_event_name: string }): HookCommand {
    const entry = Object.entries(hookCommands).find(
      ([, event]) => event === payload.hook_event_name,
    );
    if (entry === undefined) {
      throw new Error(`Unmapped Codex event ${payload.hook_event_name}`);
    }

    // SAFETY: `entry` came from `Object.entries(hookCommands)`, so its key is a `HookCommand`.
    return entry[0] as HookCommand;
  }
}
