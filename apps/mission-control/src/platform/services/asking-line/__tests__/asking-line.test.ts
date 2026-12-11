import { describe, expect, it } from 'vitest';

import { AskingLine } from '#src/platform/services/asking-line/asking-line.ts';

describe('AskingLine', () => {
  it.each([
    ['Call it x?\n\n- **Yes** works', 'Call it x?'],
    [
      '\n\nStart **it** with `now`, see [docs](https://x.test)?\r\nMore',
      'Start it with now, see docs?',
    ],
    ['- first\n- second', 'first'],
    ['use my_var_name and 2 * 3', 'use my_var_name and 2 * 3'],
    [' \n ', ''],
  ])('reads %j as %j', (question, line) => {
    expect(AskingLine.of(question)).toBe(line);
  });
});
