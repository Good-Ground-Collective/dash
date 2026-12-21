import type { Writable } from 'node:stream';

import { z } from 'zod';

import type { OutputLine } from '#src/protocol/contracts/output-line.ts';
import type { LineWriter } from '#src/protocol/services/line-writer/line-writer.ts';

const streamLineWriterPropsSchema = z.object({
  stdout: z.custom<Writable>().describe('Where protocol lines are written.'),
  stderr: z.custom<Writable>().describe('Where diagnostics are written.'),
});

export class StreamLineWriter implements LineWriter {
  private readonly stdout: Writable;
  private readonly stderr: Writable;

  constructor(props: z.input<typeof streamLineWriterPropsSchema>) {
    const { stdout, stderr } = streamLineWriterPropsSchema.parse(props);
    this.stdout = stdout;
    this.stderr = stderr;
  }

  write(line: OutputLine): void {
    this.stdout.write(`${JSON.stringify(line)}\n`);
  }

  diagnostic(text: string): void {
    this.stderr.write(`${text}\n`);
  }
}
