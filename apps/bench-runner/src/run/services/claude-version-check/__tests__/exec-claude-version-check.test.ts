import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import type { CommandRunner } from '#src/run/services/command-runner/command-runner.ts';
import { ExecClaudeVersionCheck } from '#src/run/services/claude-version-check/exec-claude-version-check.ts';

const fixedOutputPropsSchema = z.object({
  text: z.union([z.string(), z.instanceof(Error)]),
});

class FixedCommandRunner implements CommandRunner {
  readonly commands: { command: string; args: readonly string[] }[] = [];
  private readonly text: string | Error;

  constructor(props: z.input<typeof fixedOutputPropsSchema>) {
    this.text = fixedOutputPropsSchema.parse(props).text;
  }

  run(command: string, args: readonly string[]): Promise<string> {
    this.commands.push({ command, args });
    return this.text instanceof Error
      ? Promise.reject(this.text)
      : Promise.resolve(this.text);
  }

  version(): ExecClaudeVersionCheck {
    return new ExecClaudeVersionCheck({
      minimum: '2.1.326',
      timeoutMs: 1000,
      commandRunner: this,
    });
  }
}

describe('ExecClaudeVersionCheck', () => {
  it.each(['2.1.326 (Claude Code)\n', '2.1.327', '3.0.0', '2.2.0 beta'])(
    'accepts %j',
    async (printed) => {
      const output = new FixedCommandRunner({ text: printed });

      await expect(
        output.version().assertSupported('/bin/claude'),
      ).resolves.toBeUndefined();
      expect(output.commands).toEqual([
        { command: '/bin/claude', args: ['--version'] },
      ]);
    },
  );

  it.each([
    ['2.1.325 (Claude Code)', '2.1.325'],
    ['1.9.999', '1.9.999'],
    ['2.0.400', '2.0.400'],
  ])('rejects %j naming both versions', async (printed, found) => {
    await expect(
      new FixedCommandRunner({ text: printed })
        .version()
        .assertSupported('/bin/claude'),
    ).rejects.toThrow(`claude ${found} is older than 2.1.326`);
  });

  it('rejects output with no version', async () => {
    await expect(
      new FixedCommandRunner({ text: 'hello' })
        .version()
        .assertSupported('/bin/claude'),
    ).rejects.toThrow('no version in "hello"');
  });

  it('rejects when claude cannot run', async () => {
    await expect(
      new FixedCommandRunner({ text: new Error('ENOENT') })
        .version()
        .assertSupported('/x'),
    ).rejects.toThrow('Could not read the version of /x: ENOENT');
  });

  it('rejects a minimum that is not major.minor.patch', () => {
    expect(
      () => new ExecClaudeVersionCheck({ minimum: '2.1', timeoutMs: 1000 }),
    ).toThrow();
  });

  it('accepts a full major.minor.patch minimum', () => {
    expect(
      new ExecClaudeVersionCheck({ minimum: '2.1.0', timeoutMs: 1000 }),
    ).toBeInstanceOf(ExecClaudeVersionCheck);
  });
});
