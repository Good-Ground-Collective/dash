import { z } from 'zod';

import {
  ClaudeVersionTooOldError,
  ClaudeVersionUnreadableError,
} from '#src/run/errors.ts';
import type { ClaudeVersionCheck } from '#src/run/services/claude-version-check/claude-version-check.ts';
import type { CommandRunner } from '#src/run/services/command-runner/command-runner.ts';
import { ExecFileCommandRunner } from '#src/run/services/command-runner/exec-file-command-runner.ts';

const execClaudeVersionCheckPropsSchema = z.object({
  minimum: z
    .string()
    .regex(/^\d+\.\d+\.\d+$/)
    .describe(
      'The oldest claude version that is accepted, as major.minor.patch.',
    ),
  timeoutMs: z
    .number()
    .int()
    .positive()
    .describe('How long claude may take to print its version.'),
  commandRunner: z
    .custom<CommandRunner>()
    .default(() => new ExecFileCommandRunner())
    .describe('Runs the version command; defaults to running the real binary.'),
});

export class ExecClaudeVersionCheck implements ClaudeVersionCheck {
  private readonly minimum: string;
  private readonly timeoutMs: number;
  private readonly commandRunner: CommandRunner;

  constructor(props: z.input<typeof execClaudeVersionCheckPropsSchema>) {
    const valid = execClaudeVersionCheckPropsSchema.parse(props);
    this.minimum = valid.minimum;
    this.timeoutMs = valid.timeoutMs;
    this.commandRunner = valid.commandRunner;
  }

  async assertSupported(claudePath: string): Promise<void> {
    const found = await this.read(claudePath);
    if (this.compare(found, this.minimum) < 0) {
      throw new ClaudeVersionTooOldError({ found, minimum: this.minimum });
    }
  }

  private async read(claudePath: string): Promise<string> {
    let printed: string;

    try {
      printed = await this.commandRunner.run(
        claudePath,
        ['--version'],
        this.timeoutMs,
      );
    } catch (error) {
      throw new ClaudeVersionUnreadableError({
        claudePath,
        detail: error instanceof Error ? error.message : 'it did not run',
      });
    }

    const found = /\d+\.\d+\.\d+/.exec(printed)?.[0];
    if (found === undefined) {
      throw new ClaudeVersionUnreadableError({
        claudePath,
        detail: `no version in "${printed.trim()}"`,
      });
    }

    return found;
  }

  private compare(left: string, right: string): number {
    const leftParts = left.split('.').map(Number);
    const rightParts = right.split('.').map(Number);
    for (const [index, leftPart] of leftParts.entries()) {
      const difference = leftPart - (rightParts[index] ?? 0);
      if (difference !== 0) {
        return difference;
      }
    }
    return 0;
  }
}
