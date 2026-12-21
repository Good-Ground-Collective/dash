import { execFile } from 'node:child_process';

import type { CommandRunner } from '#src/run/services/command-runner/command-runner.ts';

export class ExecFileCommandRunner implements CommandRunner {
  run(
    command: string,
    args: readonly string[],
    timeoutMs: number,
  ): Promise<string> {
    return new Promise((resolve, reject) => {
      execFile(
        command,
        [...args],
        { timeout: timeoutMs, encoding: 'utf8' },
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
