import type { HookCallback } from '@anthropic-ai/claude-agent-sdk/core';

/**
 * Asks for the owner's waiting messages when the session can take them in: at the end of a step,
 * so Claude Code reads them after it, and while no turn runs.
 */
export interface StepMessages {
  /**
   * Run after each tool call. For a main-session tool it holds the result back until the waiting
   * messages have arrived, or the wait runs out; a subagent's tool is not a step of the session.
   */
  readonly afterStep: HookCallback;
  /** Says no turn runs, so a message may be delivered whenever it comes. */
  askWhileIdle(): void;
  /**
   * An ask was answered: its messages have all arrived. Only the step still held for `askId` is
   * let go, so a late answer, or one to an idle ask, releases nothing.
   */
  answered(askId?: number): void;
}
