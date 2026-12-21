import type { Writable } from 'node:stream';

import type { OutputLine } from '#src/protocol/output-line.ts';

export interface LineWriter {
  /** Writes one protocol line to stdout. */
  write(line: OutputLine): void;
  /** Writes a diagnostic to stderr. */
  diagnostic(text: string): void;
}

export class StreamLineWriter implements LineWriter {
  private readonly stdout: Writable;
  private readonly stderr: Writable;

  constructor(props: { stdout: Writable; stderr: Writable }) {
    this.stdout = props.stdout;
    this.stderr = props.stderr;
  }

  write(line: OutputLine): void {
    this.stdout.write(`${JSON.stringify(line)}\n`);
  }

  diagnostic(text: string): void {
    this.stderr.write(`${text}\n`);
  }
}
