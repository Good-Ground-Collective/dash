import { describe, expect, it } from 'vitest';

import {
  type SimpleCommand,
  ShellLineReader,
} from '#src/services/mission-scope/shell-line-reader.js';

describe('ShellLineReader words and quotes', () => {
  it.each<[string, SimpleCommand]>([
    ['', { words: [], operator: '', end: 0 }],
    ['a  b\tc', { words: ['a', 'b', 'c'], operator: '', end: 6 }],
    [
      'echo "a|b;c&d#e"',
      { words: ['echo', 'a|b;c&d#e'], operator: '', end: 16 },
    ],
    ["echo 'a b'c", { words: ['echo', 'a bc'], operator: '', end: 11 }],
    ["echo 'a\\b'", { words: ['echo', 'a\\b'], operator: '', end: 10 }],
  ])('reads %j', (source, expected) => {
    expect(ShellLineReader.simpleCommand(source, 0)).toEqual(expected);
  });

  it('reads from a start index', () => {
    expect(ShellLineReader.simpleCommand('a; b c', 2)).toEqual({
      words: ['b', 'c'],
      operator: '',
      end: 6,
    });
  });
});

describe('ShellLineReader operators', () => {
  it.each<[string, string, number]>([
    ['a && b', '&&', 4],
    ['a || b', '||', 4],
    ['a ; b', ';', 3],
    ['a | b', '|', 3],
    ['a |& b', '|', 4],
    ['a & b', '&', 3],
    ['a <<EOF', '<<', 4],
    ['a\nb', '\n', 2],
  ])('ends %j with %j', (source, operator, end) => {
    expect(ShellLineReader.simpleCommand(source, 0)).toEqual({
      words: ['a'],
      operator,
      end,
    });
  });
});

describe('ShellLineReader redirections', () => {
  it.each<string>([
    'a > out',
    'a >out',
    'a >> out',
    'a 2> err',
    'a 2>&1',
    'a >&2',
    'a &> out',
    'a &>> out',
    'a < in',
    'a >| out',
    'a 2>&1 "b c"',
  ])('leaves no word for the redirection in %j', (source) => {
    const read = ShellLineReader.simpleCommand(source, 0);

    expect(read?.words).toEqual(
      source.endsWith('"b c"') ? ['a', 'b c'] : ['a'],
    );
    expect(read?.operator).toBe('');
  });

  it.each<[string, string[]]>([
    ['a "2">err', ['a', '2']],
    ['a 2&>out', ['a', '2']],
    ['a 2&>>out', ['a', '2']],
    ['a x2>err', ['a', 'x2']],
    ['a 2> err', ['a']],
  ])(
    'drops a number only before a descriptor redirection in %j',
    (source, words) => {
      expect(ShellLineReader.simpleCommand(source, 0)?.words).toEqual(words);
    },
  );

  it('keeps reading after a redirection up to the next operator', () => {
    expect(ShellLineReader.simpleCommand('a 2>&1 | tail -3', 0)).toEqual({
      words: ['a'],
      operator: '|',
      end: 8,
    });
  });
});

describe('ShellLineReader comments', () => {
  it('ends a comment at the newline', () => {
    expect(ShellLineReader.simpleCommand('a # note\nb', 0)).toEqual({
      words: ['a'],
      operator: '#',
      end: 8,
    });
  });

  it('ends a comment at the end of the source', () => {
    expect(ShellLineReader.simpleCommand('a # note', 0)).toEqual({
      words: ['a'],
      operator: '#',
      end: 8,
    });
  });

  it('keeps a hash inside a word', () => {
    expect(ShellLineReader.simpleCommand('a b#c', 0)?.words).toEqual([
      'a',
      'b#c',
    ]);
  });
});

describe('ShellLineReader refuses', () => {
  it.each<string>([
    'a \\; b',
    'echo "a \\" b"',
    'a `b`',
    'a $(b)',
    '(a)',
    'a "$(b)"',
    'a "`b`"',
    'a "unterminated',
    "a 'unterminated",
  ])('reads nothing from %j', (source) => {
    expect(ShellLineReader.simpleCommand(source, 0)).toBeUndefined();
  });
});
