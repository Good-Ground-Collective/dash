import { createInterface } from 'node:readline';
import type { Interface } from 'node:readline';
import type { Readable } from 'node:stream';

import { z } from 'zod';

import type { LineReader } from '#src/protocol/services/line-reader/line-reader.ts';

const readlineLineReaderPropsSchema = z.object({
  input: z.custom<Readable>().describe('The stream the lines are read from.'),
});

export class ReadlineLineReader implements LineReader {
  private readonly readline: Interface;
  private readonly iterator: AsyncIterator<string>;

  constructor(props: z.input<typeof readlineLineReaderPropsSchema>) {
    const { input } = readlineLineReaderPropsSchema.parse(props);
    this.readline = createInterface({ input, crlfDelay: Infinity });
    this.iterator = this.readline[Symbol.asyncIterator]();
  }

  async next(): Promise<string | null> {
    for (;;) {
      const item = await this.iterator.next();
      if (item.done === true) {
        return null;
      }
      if (item.value.trim() !== '') {
        return item.value;
      }
    }
  }

  close(): void {
    this.readline.close();
  }
}
