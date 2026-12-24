import { execFile } from 'node:child_process';

import { z } from 'zod';

import type {
  CommandRunner,
  CommandRunOptions,
} from '#src/run/services/command-runner/command-runner.ts';

const defaultMaxBufferBytes = 1024 * 1024;

/** A command that ran to its own exit: not one that could not start, was killed or overflowed. */
const nonZeroExitSchema = z.object({
  code: z.number(),
  killed: z.literal(false),
});

export class ExecFileCommandRunner implements CommandRunner {
  run(
    command: string,
    args: readonly string[],
    timeoutMs: number,
    options: CommandRunOptions = {},
  ): Promise<string> {
    const { cwd, keepStdoutOnNonZeroExit = false } = options;
    const maxBuffer = options.maxBufferBytes ?? defaultMaxBufferBytes;
    return new Promise((resolve, reject) => {
      execFile(
        command,
        [...args],
        { timeout: timeoutMs, encoding: 'utf8', cwd, maxBuffer },
        (error, stdout) => {
          const kept =
            keepStdoutOnNonZeroExit &&
            nonZeroExitSchema.safeParse(error).success;
          if (error === null || kept) {
            resolve(stdout);
          } else {
            reject(error);
          }
        },
      );
    });
  }
}
