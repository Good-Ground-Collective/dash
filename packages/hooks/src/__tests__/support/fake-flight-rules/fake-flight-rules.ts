import { chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { vi } from 'vitest';

import type { MissionSnapshot } from '#src/services/mission-status/flight-rules-mission-source.js';

interface FakeFlightRulesBehavior {
  stdout: string;
  exitCode: number;
  sleepSeconds: number;
}

/**
 * A `flight-rules` executable in a scratch directory, put alone on the PATH for one test. It
 * records the working directory and arguments of each run and prints whatever the test last set.
 */
export class FakeFlightRules {
  private readonly directory: string;

  private constructor(directory: string) {
    this.directory = directory;
    vi.stubEnv('PATH', directory);
  }

  async prints(status: MissionSnapshot, exitCode = 0): Promise<void> {
    await this.printsText(JSON.stringify(status), exitCode);
  }

  async printsText(stdout: string, exitCode = 0): Promise<void> {
    await this.behave({ stdout, exitCode, sleepSeconds: 0 });
  }

  async hangs(): Promise<void> {
    await this.behave({ stdout: '', exitCode: 0, sleepSeconds: 30 });
  }

  /** One `<working directory> <arguments>` line per run so far. */
  async calls(): Promise<string[]> {
    const log = await readFile(
      path.join(this.directory, 'calls.log'),
      'utf8',
    ).catch(() => '');

    return log.split('\n').filter((line) => line !== '');
  }

  async restorePath(): Promise<void> {
    vi.unstubAllEnvs();
    await rm(this.directory, { recursive: true, force: true });
  }

  private async behave(behavior: FakeFlightRulesBehavior): Promise<void> {
    await writeFile(path.join(this.directory, 'stdout'), behavior.stdout);
    await writeFile(
      path.join(this.directory, 'exit-code'),
      String(behavior.exitCode),
    );
    await writeFile(
      path.join(this.directory, 'sleep-seconds'),
      String(behavior.sleepSeconds),
    );
  }

  /** The v1 status of a finished epic. */
  static snapshot(
    changes: { kind?: 'epic' | 'initiative'; id?: string } = {},
  ): MissionSnapshot {
    return {
      v: 1,
      scope: {
        kind: changes.kind ?? 'epic',
        id: changes.id ?? '10',
        title: 'Example mission',
      },
      epicInFlight: null,
      complete: true,
      next: ['none'],
      counts: {
        startable: 0,
        inFlight: 0,
        mergeable: 0,
        awaitingHuman: 0,
        blocked: 0,
        done: 0,
      },
      startable: [],
      inFlight: [],
      mergeable: [],
      awaitingHuman: [],
      blocked: [],
      done: [],
      cycles: [],
      crossEpicEdges: [],
      warnings: [],
    };
  }

  /** Installs the executable under `parent` and puts it alone on the PATH. */
  static async install(parent: string): Promise<FakeFlightRules> {
    const directory = path.join(parent, 'fake-bin');
    await mkdir(directory, { recursive: true });
    const fake = new FakeFlightRules(directory);

    await writeFile(
      path.join(directory, 'flight-rules'),
      [
        '#!/bin/sh',
        'PATH=/bin:/usr/bin',
        'here=$(dirname "$0")',
        'echo "$PWD $*" >> "$here/calls.log"',
        'seconds=$(cat "$here/sleep-seconds")',
        '[ "$seconds" = 0 ] || exec sleep "$seconds"',
        'cat "$here/stdout"',
        'exit "$(cat "$here/exit-code")"',
        '',
      ].join('\n'),
    );
    await chmod(path.join(directory, 'flight-rules'), 0o755);
    await fake.printsText('');

    return fake;
  }

  /** Puts a directory with no executables on the PATH, as a machine without flight-rules has. */
  static async uninstalled(parent: string): Promise<FakeFlightRules> {
    const directory = path.join(parent, 'empty-bin');
    await mkdir(directory, { recursive: true });

    return new FakeFlightRules(directory);
  }
}
