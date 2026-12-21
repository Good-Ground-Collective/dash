import { PassThrough } from 'node:stream';

import { describe, expect, it } from 'vitest';

import { ReadlineLineReader } from '#src/protocol/services/line-reader/readline-line-reader.ts';

describe('ReadlineLineReader', () => {
  it('yields non-empty lines in order, then null at the end', async () => {
    const input = new PassThrough();
    const reader = new ReadlineLineReader({ input });
    input.write('one\n\ntwo\r\n');
    input.end();

    expect(await reader.next()).toBe('one');
    expect(await reader.next()).toBe('two');
    expect(await reader.next()).toBeNull();
  });
});
