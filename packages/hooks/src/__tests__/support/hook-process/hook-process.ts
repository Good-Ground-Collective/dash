import { type ChildProcess, execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { FakeIngest } from '#src/__tests__/support/fake-ingest.js';
import { RecordedPayloads } from '#src/__tests__/support/recorded-payloads.js';
import type { ScratchState } from '#src/__tests__/support/scratch-state.js';

export interface HookRun {
  code: number | null;
  stdout: string;
  stderr: string;
}

/** Runs the real `dash-hooks` entry point from source, as Claude Code would, in its own process. */
export class HookProcess {
  static readonly ENTRY = fileURLToPath(
    new URL('../../../bin/dash-hooks.ts', import.meta.url),
  );

  static readonly ARGS = [
    '--conditions=@good-ground-collective/dash-hooks-source',
    HookProcess.ENTRY,
  ];

  /** Only the scratch directory, so no test reads the real `~/.config/dash/hooks.json` or sends to a real Mission Control. */
  static env(stateDirectory: string, extra: Record<string, string> = {}) {
    return {
      DASH_STATE_DIR: stateDirectory,
      HOME: stateDirectory,
      XDG_CONFIG_HOME: stateDirectory,
      ...extra,
    };
  }

  /** The relay environment for the fake ingest, with a short idle period and poll. */
  static relayEnv(url: string) {
    return {
      DASH_API_URL: url,
      DASH_API_KEY: FakeIngest.API_KEY,
      DASH_REPORTER_NAME: FakeIngest.REPORTER,
      DASH_RELAY_IDLE_MS: '100',
      DASH_RELAY_POLL_MS: '20',
    };
  }

  static run(props: {
    stateDirectory: string;
    command: string;
    stdin: string;
    env?: Record<string, string>;
    args?: string[];
    directory?: string;
    onStart?: ((child: ChildProcess) => void) | undefined;
  }): Promise<HookRun> {
    return new Promise((resolve) => {
      const child = execFile(
        process.execPath,
        [...HookProcess.ARGS, ...(props.args ?? [props.command])],
        {
          env: HookProcess.env(props.stateDirectory, props.env),
          cwd: props.directory,
        },
        (_error, stdout, stderr) => {
          resolve({ code: child.exitCode, stdout, stderr });
        },
      );
      props.onStart?.(child);
      child.stdin?.end(props.stdin);
    });
  }

  /** `count` subagent-start hooks of one session, all launched before any has finished. */
  static subagentStartsAtOnce(
    scratch: ScratchState,
    group: number,
    count: number,
  ): Promise<HookRun[]> {
    const payload = RecordedPayloads.for('subagent-start', {
      cwd: scratch.directory,
      transcriptPath: 'unused',
    });
    return Promise.all(
      Array.from({ length: count }, (_, index) =>
        HookProcess.run({
          stateDirectory: scratch.directory,
          command: 'subagent-start',
          stdin: JSON.stringify({
            ...payload,
            agent_id: `agent-${group}-${index}`,
          }),
        }),
      ),
    );
  }
}
