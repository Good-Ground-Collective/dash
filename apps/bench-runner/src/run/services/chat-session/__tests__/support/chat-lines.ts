import { StartLines } from '#src/protocol/__tests__/support/start-lines.ts';
import type { StartOverrides } from '#src/protocol/__tests__/support/start-lines.ts';

const starts = new StartLines();

/** Builds the chat `start` line and the expected `turn.end` lines a chat test reads. */
export class ChatLines {
  /** A chat `start` line with a 60 s idle timeout; `extra` replaces or adds fields. */
  start(extra: StartOverrides = {}): string {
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

  /**
   * The `idle` line a chat session writes when it exits idle. `completed` and `failed` are a life
   * of that one turn; a `x-then-y` life is of both turns, with the last result's cost and the
   * turns summed; `none` is a life with no turn end.
   */
  idle(
    sessionId = 'session-1',
    last:
      | 'completed'
      | 'failed'
      | 'completed-then-failed'
      | 'failed-then-completed'
      | 'completed-twice'
      | 'none' = 'completed',
  ): string {
    if (last === 'none') {
      return JSON.stringify({ type: 'idle', sessionId });
    }
    const spend = {
      completed: { costUsd: 0.25, numTurns: 3 },
      failed: { costUsd: 0.5, numTurns: 2 },
      'completed-then-failed': { costUsd: 0.5, numTurns: 5 },
      'failed-then-completed': { costUsd: 0.25, numTurns: 5 },
      'completed-twice': { costUsd: 0.25, numTurns: 6 },
    }[last];
    return JSON.stringify({ type: 'idle', sessionId, ...spend });
  }

  /** Everything after the `ready` line. */
  afterReady(lines: string[]): string[] {
    return lines.slice(1);
  }
}
