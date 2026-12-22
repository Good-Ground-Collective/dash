import type { StartLine } from '#src/protocol/contracts/start-line.schema.ts';

/**
 * The time limit of a run. A research run may take the start line's `timeLimitMs`, but not past its
 * `deadline`. A chat has no limit: the daemon ends it on its silence limit and the runner ends it
 * on its idle timeout.
 */
export class ChatRunLimits {
  /** Milliseconds the run may take from `now`, or null when it has no time limit. */
  timeAllowed(props: {
    start: Pick<StartLine, 'kind' | 'timeLimitMs' | 'deadline'>;
    now: number;
  }): number | null {
    const { start, now } = props;
    if (start.kind === 'chat') {
      return null;
    }
    return Math.min(start.timeLimitMs, Date.parse(start.deadline) - now);
  }
}
