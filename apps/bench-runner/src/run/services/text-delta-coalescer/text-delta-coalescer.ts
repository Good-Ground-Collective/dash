export interface TextDeltaCoalescer {
  /** Buffers streamed text; one emit carries everything buffered when the interval ends. */
  add(text: string): void;
  /** Drops what is buffered and stops the interval, because finished text supersedes it. */
  discard(): void;
}
