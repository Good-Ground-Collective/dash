import type { CommandOutput } from '#src/run/command-output.ts';
import { ProcessCommandOutput } from '#src/run/command-output.ts';
import {
  ClaudeVersionTooOldError,
  ClaudeVersionUnreadableError,
} from '#src/run/run-errors.ts';

export interface ClaudeVersion {
  /** Resolves when the claude at `claudePath` is new enough; rejects otherwise. */
  assertSupported(claudePath: string): Promise<void>;
}

export class ExecClaudeVersion implements ClaudeVersion {
  private readonly minimum: string;
  private readonly timeoutMs: number;
  private readonly output: CommandOutput;

  constructor(props: {
    minimum: string;
    timeoutMs: number;
    output?: CommandOutput;
  }) {
    this.minimum = props.minimum;
    this.timeoutMs = props.timeoutMs;
    this.output = props.output ?? new ProcessCommandOutput();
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
      printed = await this.output.run(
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
