import { createInterface } from 'node:readline';
import type { Interface } from 'node:readline';
import type { Readable } from 'node:stream';

export interface LineReader {
  /** The next non-empty line, or null once the input has ended. */
  next(): Promise<string | null>;
  close(): void;
}

export class ReadlineLineReader implements LineReader {
  private readonly readline: Interface;
  private readonly iterator: AsyncIterator<string>;

  constructor(props: { input: Readable }) {
    this.readline = createInterface({
      input: props.input,
      crlfDelay: Infinity,
    });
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
