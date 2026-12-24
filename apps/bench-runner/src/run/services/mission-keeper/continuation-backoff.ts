import { z } from 'zod';

const continuationBackoffPropsSchema = z.object({
  minDelayMs: z.number().int().positive().describe('The shortest wait.'),
  maxDelayMs: z.number().int().positive().describe('The longest wait.'),
});

/**
 * How long a mission waits before it is prompted again: the wait doubles while the mission shows
 * the same next actions, and starts over once they change.
 */
export class ContinuationBackoff {
  private readonly props: z.output<typeof continuationBackoffPropsSchema>;
  private delay: number | null = null;
  private fingerprint: string | null = null;

  constructor(props: z.input<typeof continuationBackoffPropsSchema>) {
    this.props = continuationBackoffPropsSchema.parse(props);
  }

  get delayMs(): number {
    return this.delay ?? this.props.minDelayMs;
  }

  /** Takes the next actions a status read showed; null, for a failed read, counts as unchanged. */
  record(nextActions: string | null): void {
    const fingerprint = nextActions ?? this.fingerprint;
    this.delay =
      this.delay === null || fingerprint !== this.fingerprint
        ? this.props.minDelayMs
        : Math.min(this.delay * 2, this.props.maxDelayMs);
    this.fingerprint = fingerprint;
  }

  reset(): void {
    this.delay = null;
    this.fingerprint = null;
  }
}
