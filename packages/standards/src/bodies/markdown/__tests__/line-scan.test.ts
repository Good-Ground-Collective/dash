import { describe, expect, it } from 'vitest';

import { LineScan } from '#src/bodies/markdown/line-scan.js';

describe('LineScan.codeSpans', () => {
  it('opens a one-backtick span after an escaped run of two', () => {
    const text = 'a \\``b` c';
    const spans = new LineScan().codeSpans(text, 0);

    expect([...spans]).toEqual([[3, text.lastIndexOf('`') + 1]]);
  });

  it('opens no span when an escaped run of two meets a run of two', () => {
    const spans = new LineScan().codeSpans('a \\``b`` c', 0);

    expect(spans.size).toBe(0);
  });
});
