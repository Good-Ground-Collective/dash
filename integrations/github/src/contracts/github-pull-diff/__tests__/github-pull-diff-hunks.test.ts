import { describe, expect, it } from 'vitest';

import { GithubPullDiffHunks } from '#src/contracts/github-pull-diff/github-pull-diff-hunks.ts';

class Patch {
  static parse(patch: string) {
    return GithubPullDiffHunks.parse({ path: 'src/app.ts', patch });
  }
}

describe('GithubPullDiffHunks lines', () => {
  it('numbers context, removed and added lines on the side each exists', () => {
    const patch = [
      '@@ -10,3 +10,3 @@ function total()',
      ' keep',
      '-old',
      '+new',
      ' tail',
    ].join('\n');

    expect(Patch.parse(patch)).toEqual([
      {
        id: 'src/app.ts@-10,3+10,3',
        header: '@@ -10,3 +10,3 @@ function total()',
        section: 'function total()',
        oldStart: 10,
        oldLines: 3,
        newStart: 10,
        newLines: 3,
        lines: [
          { kind: 'context', text: 'keep', oldLine: 10, newLine: 10 },
          { kind: 'removed', text: 'old', oldLine: 11, newLine: null },
          { kind: 'added', text: 'new', oldLine: null, newLine: 11 },
          { kind: 'context', text: 'tail', oldLine: 12, newLine: 12 },
        ],
      },
    ]);
  });
});

describe('GithubPullDiffHunks hunks', () => {
  it.each([' ', ' '])(
    'keeps a section containing a line separator on its own hunk (%#)',
    (separator) => {
      const section = `fn${separator}x`;
      const patch = [
        '@@ -1,2 +1,2 @@',
        ' a',
        '-b',
        `@@ -9,2 +9,2 @@ ${section}`,
        ' c',
        '+d',
      ].join('\n');

      const hunks = Patch.parse(patch);

      expect(hunks).toHaveLength(2);
      expect(hunks[0]?.lines.map(({ text }) => text)).toEqual(['a', 'b']);
      expect(hunks[1]).toMatchObject({ section, oldStart: 9, newStart: 9 });
      expect(hunks[1]?.lines.map(({ text }) => text)).toEqual(['c', 'd']);
    },
  );

  it('reads several hunks of one file, each numbered from its own start', () => {
    const patch = [
      '@@ -1,2 +1,3 @@',
      ' a',
      '+b',
      ' c',
      '@@ -20,2 +21,2 @@ class Cart',
      '-x',
      '+y',
      ' z',
    ].join('\n');

    const hunks = Patch.parse(patch);

    expect(hunks.map(({ id }) => id)).toEqual([
      'src/app.ts@-1,2+1,3',
      'src/app.ts@-20,2+21,2',
    ]);
    expect(hunks[1]?.lines[0]).toEqual({
      kind: 'removed',
      text: 'x',
      oldLine: 20,
      newLine: null,
    });
    expect(hunks[1]?.lines[1]).toEqual({
      kind: 'added',
      text: 'y',
      oldLine: null,
      newLine: 21,
    });
  });

  it('counts an omitted count as one line', () => {
    const [hunk] = Patch.parse('@@ -5 +5 @@\n-a\n+b');

    expect(hunk).toMatchObject({
      id: 'src/app.ts@-5,1+5,1',
      oldLines: 1,
      newLines: 1,
    });
  });
});

describe('GithubPullDiffHunks ranges and markers', () => {
  it('reads an added file, which has no old lines', () => {
    const [hunk] = Patch.parse('@@ -0,0 +1,2 @@\n+one\n+two');

    expect(hunk).toMatchObject({
      id: 'src/app.ts@-0,0+1,2',
      oldStart: 0,
      oldLines: 0,
    });
    expect(hunk?.lines).toEqual([
      { kind: 'added', text: 'one', oldLine: null, newLine: 1 },
      { kind: 'added', text: 'two', oldLine: null, newLine: 2 },
    ]);
  });

  it('reads a removed file, which has no new lines', () => {
    const [hunk] = Patch.parse('@@ -1,2 +0,0 @@\n-one\n-two');

    expect(hunk).toMatchObject({ newStart: 0, newLines: 0 });
    expect(hunk?.lines).toEqual([
      { kind: 'removed', text: 'one', oldLine: 1, newLine: null },
      { kind: 'removed', text: 'two', oldLine: 2, newLine: null },
    ]);
  });

  it('leaves the no-newline marker out of the lines', () => {
    const patch = [
      '@@ -1 +1 @@',
      '-a',
      '\\ No newline at end of file',
      '+b',
      '\\ No newline at end of file',
    ].join('\n');

    expect(Patch.parse(patch)[0]?.lines.map(({ text }) => text)).toEqual([
      'a',
      'b',
    ]);
  });

  it('reads CRLF line endings without carrying the carriage return', () => {
    const [hunk] = Patch.parse('@@ -1,2 +1,2 @@ fn\r\n a\r\n-b\r\n+c\r\n');

    expect(hunk?.section).toBe('fn');
    expect(hunk?.lines).toEqual([
      { kind: 'context', text: 'a', oldLine: 1, newLine: 1 },
      { kind: 'removed', text: 'b', oldLine: 2, newLine: null },
      { kind: 'added', text: 'c', oldLine: null, newLine: 2 },
    ]);
  });

  it('gives an empty section when the header names none', () => {
    expect(Patch.parse('@@ -1 +1 @@\n-a\n+b')[0]?.section).toBe('');
  });

  it('derives each id from the file path and the hunk’s range', () => {
    const patch = '@@ -1,2 +1,2 @@\n a\n-b\n+c\n@@ -9 +9 @@\n-d\n+e';

    expect(Patch.parse(patch).map(({ id }) => id)).toEqual([
      'src/app.ts@-1,2+1,2',
      'src/app.ts@-9,1+9,1',
    ]);
  });
});
