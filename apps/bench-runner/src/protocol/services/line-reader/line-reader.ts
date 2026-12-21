export interface LineReader {
  /** The next non-empty line, or null once the input has ended. */
  next(): Promise<string | null>;
  close(): void;
}
