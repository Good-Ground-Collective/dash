import { StartLines } from '#src/protocol/__tests__/support/start-lines.ts';

const starts = new StartLines();

/** Builds the chat `start` line and the expected `turn.end` lines a chat test reads. */
export class ChatLines {
  /** A chat `start` line with a 60 s idle timeout; `extra` replaces or adds fields. */
  start(extra: Record<string, string | number> = {}): string {
    return starts.text({ kind: 'chat', idleTimeoutMs: 60_000, ...extra });
  }

  /** The `turn.end` line the success or failure fixture produces. */
  turnEnd(
    outcome: 'completed' | 'interrupted' | 'failed',
    errors: string[] = [],
  ): string {
    const completed = outcome === 'completed';
    return JSON.stringify({
      type: 'turn.end',
      sessionId: 'session-1',
      costUsd: completed ? 0.25 : 0.5,
      numTurns: completed ? 3 : 2,
      durationMs: completed ? 1234 : 99,
      outcome,
      errors,
    });
  }

  /** The `idle` line a chat session writes when it exits idle. */
  idle(sessionId = 'session-1'): string {
    return JSON.stringify({ type: 'idle', sessionId });
  }

  /** Everything after the `ready` line. */
  afterReady(lines: string[]): string[] {
    return lines.slice(1);
  }
}
