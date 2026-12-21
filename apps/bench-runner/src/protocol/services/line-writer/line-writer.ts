import type { OutputLine } from '#src/protocol/contracts/output-line.ts';

export interface LineWriter {
  /** Writes one protocol line to stdout. */
  write(line: OutputLine): void;
  /** Writes a diagnostic to stderr. */
  diagnostic(text: string): void;
}
