import { execFile } from 'node:child_process';

export interface CommandOutput {
  /** Runs a command and resolves with what it printed on stdout. */
  run(
    command: string,
    args: readonly string[],
    timeoutMs: number,
  ): Promise<string>;
}

export class ProcessCommandOutput implements CommandOutput {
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
