import { describe, expect, it } from 'vitest';

import type { CommandRunOptions } from '#src/run/services/command-runner/command-runner.ts';
import { ExecFileCommandRunner } from '#src/run/services/command-runner/exec-file-command-runner.ts';

const runner = new ExecFileCommandRunner();
const exitsNonZero = "process.stdout.write('status'); process.exitCode = 1";

class NodeScript {
  run(script: string, options: CommandRunOptions, timeoutMs = 10_000) {
    return runner.run(process.execPath, ['-e', script], timeoutMs, options);
  }
}

const node = new NodeScript();

describe('ExecFileCommandRunner exit codes', () => {
  it('fails on a non-zero exit', async () => {
    await expect(node.run(exitsNonZero, {})).rejects.toMatchObject({ code: 1 });
  });

  it('keeps what a non-zero exit printed when asked to', async () => {
    await expect(
      node.run(exitsNonZero, { keepStdoutOnNonZeroExit: true }),
    ).resolves.toBe('status');
  });
});

describe('ExecFileCommandRunner failures that keep no stdout', () => {
  const keep = { keepStdoutOnNonZeroExit: true };

  it('fails when the command does not exist', async () => {
    await expect(
      runner.run('/nonexistent/command', [], 10_000, keep),
    ).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('fails when the command is killed for running too long', async () => {
    await expect(
      node.run('setInterval(() => {}, 1000)', keep, 200),
    ).rejects.toMatchObject({ killed: true });
  });

  it('fails when the command prints too much', async () => {
    await expect(
      node.run("process.stdout.write('x'.repeat(100))", {
        ...keep,
        maxBufferBytes: 10,
      }),
    ).rejects.toMatchObject({ code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' });
  });
});
