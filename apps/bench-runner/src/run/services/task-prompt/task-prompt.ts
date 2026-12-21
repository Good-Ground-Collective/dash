import type { StartLine } from '#src/protocol/contracts/start-line.schema.ts';

export interface TaskPrompt {
  /** The user prompt: earlier turns as quoted context, then the question as data. */
  prompt(start: StartLine): string;
  /** Instructions appended to the Claude Code system prompt. */
  instructions(): string;
}
