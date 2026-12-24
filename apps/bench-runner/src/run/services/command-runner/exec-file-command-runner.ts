import { execFile } from 'node:child_process';

import type { CommandRunner } from '#src/run/services/command-runner/command-runner.ts';

export class ExecFileCommandRunner implements CommandRunner {
  run(
    command: string,
    args: readonly string[],
    timeoutMs: number,
    options: { cwd?: string } = {},
  ): Promise<string> {
    return new Promise((resolve, reject) => {
      execFile(
        command,
        [...args],
        { timeout: timeoutMs, encoding: 'utf8', cwd: options.cwd },
        (error, stdout) => {
          if (error === null) {
            resolve(stdout);
          } else {
            reject(error);
          }
        },
      );
    });
  }
}
