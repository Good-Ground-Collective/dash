import type { OutputLine } from '#src/protocol/contracts/output-line.ts';
import type { LineWriter } from '#src/protocol/services/line-writer/line-writer.ts';

/** A `LineWriter` that keeps what it is given. */
export class RecordingLineWriter implements LineWriter {
  readonly lines: OutputLine[] = [];
  readonly diagnostics: string[] = [];

  write(line: OutputLine): void {
    this.lines.push(line);
  }

  diagnostic(text: string): void {
    this.diagnostics.push(text);
  }
}
