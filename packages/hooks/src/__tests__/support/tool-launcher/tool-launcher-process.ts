import { type ChildProcess, spawn } from 'node:child_process';

import { z } from 'zod';

import { RealWait } from '#src/__tests__/support/real-wait/real-wait.js';

const toolLauncherProcessPropsSchema = z.object({
  script: z.string().describe('Path of the launcher script to run.'),
  env: z
    .record(z.string(), z.string().optional())
    .transform((env) =>
      Object.fromEntries(
        Object.entries(env).filter(
          (entry): entry is [string, string] => entry[1] !== undefined,
        ),
      ),
    )
    .describe(
      'The whole environment; an entry set to `undefined` is left out.',
    ),
});

/** How a launcher ended: its exit code, or `null` with the signal that killed it. */
export interface LauncherExit {
  code: number | null;
  signal: NodeJS.Signals | null;
}

/**
 * Runs a plugin's tool launcher as Claude Code does, with its stdin and stdout piped, and keeps
 * everything it wrote to stdout and stderr.
 */
export class ToolLauncherProcess {
  stdout = '';
  stderr = '';

  private readonly child: ChildProcess;
  private readonly exited: Promise<LauncherExit>;

  constructor(props: z.input<typeof toolLauncherProcessPropsSchema>) {
    const { script, env } = toolLauncherProcessPropsSchema.parse(props);
    this.child = spawn(script, [], { env, stdio: ['pipe', 'pipe', 'pipe'] });
    this.exited = new Promise((resolve) => {
      this.child.on('close', (code, signal) => {
        resolve({ code, signal });
      });
    });
    this.child.stdout?.on('data', (chunk: Buffer) => {
      this.stdout += chunk.toString();
    });
    this.child.stderr?.on('data', (chunk: Buffer) => {
      this.stderr += chunk.toString();
    });
  }

  get pid(): number | undefined {
    return this.child.pid;
  }

  /** Sends `text` to the launcher's stdin. */
  write(text: string): void {
    this.child.stdin?.write(text);
  }

  /** Closes the launcher's stdin, as Claude Code does when a session ends. */
  closeInput(): void {
    this.child.stdin?.end();
  }

  /** Sends `signal` to the launcher process itself. */
  signal(signal: NodeJS.Signals): void {
    this.child.kill(signal);
  }

  /** Waits up to `timeoutMs` for the launcher to exit and its output to end. */
  async exit(timeoutMs?: number): Promise<LauncherExit> {
    return RealWait.within(this.exited, 'the launcher to exit', timeoutMs);
  }

  /** Ends the launcher if a test failed before it did. Only this launcher's own process is signalled. */
  kill(): void {
    this.child.stdin?.destroy();
    this.child.kill('SIGKILL');
  }
}
