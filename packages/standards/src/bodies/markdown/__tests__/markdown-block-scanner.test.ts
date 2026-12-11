import { describe, expect, it } from 'vitest';

import { InlineDetailsCases } from '#src/bodies/__tests__/support/inline-details-cases.js';
import { FenceAwareMarkdownBlockScanner } from '#src/bodies/markdown/markdown-block-scanner.js';

const scanner = new FenceAwareMarkdownBlockScanner({
  headingLevel: 2,
  detailsSummaries: [/walkthrough/i],
});

describe('FenceAwareMarkdownBlockScanner', () => {
  it('splits on headings of its level and keeps the preamble', () => {
    const segments = scanner.scan('intro\n\n## One\n\ntext\n### Sub\n## Two\n');

    expect(segments.map(({ kind, heading }) => [kind, heading])).toEqual([
      ['preamble', undefined],
      ['heading', 'One'],
      ['heading', 'Two'],
    ]);
  });

  it('does not split on a heading inside a fence', () => {
    expect(scanner.scan('## One\n```\n## Two\n```\n')).toHaveLength(1);
  });

  it('makes a matching details block its own segment with the blank lines after it', () => {
    const segments = scanner.scan(
      '## One\n\n<details><summary>Walkthrough</summary>\n\nx\n\n</details>\n\n\n## Two\n',
    );

    expect(segments[1]).toEqual({
      kind: 'details',
      heading: 'Walkthrough',
      markdown:
        '<details><summary>Walkthrough</summary>\n\nx\n\n</details>\n\n\n',
    });
  });

  it('treats an unclosed details block as ordinary text', () => {
    expect(
      scanner.scan('<details><summary>Walkthrough</summary>\n## One\n'),
    ).toHaveLength(2);
  });

  it('scans 200,000 characters of unclosed details lines within the time limit', () => {
    const markdown = '<details\n'.repeat(25_000);
    const segments = scanner.scan(markdown);

    expect(segments.map(({ markdown }) => markdown).join('')).toBe(markdown);
    expect(segments).toHaveLength(1);
  }, 2000);

  it('keeps every byte of many unclosed details lines', () => {
    const markdown = '<details\n'.repeat(50);

    expect(
      scanner
        .scan(markdown)
        .map(({ markdown }) => markdown)
        .join(''),
    ).toBe(markdown);
  });

  it('scans a heading with 200,000 spaces before its last character within the time limit', () => {
    const segments = scanner.scan(`## a${' '.repeat(200_000)}b`);

    expect(segments[0]?.heading).toBe(`a${' '.repeat(200_000)}b`);
  }, 2000);
});

describe('FenceAwareMarkdownBlockScanner closing sequences', () => {
  it('drops an optional closing sequence from the heading text and keeps the markdown', () => {
    const cases: [string, string][] = [
      ['## Solution ##\n', 'Solution'],
      ['## Solution ##   \n', 'Solution'],
      ['## Solution\t##\t\n', 'Solution'],
      ['## ##\n', ''],
      ['## C#\n', 'C#'],
      ['## Solution#\n', 'Solution#'],
      ['## Solution \\##\n', 'Solution \\##'],
    ];

    for (const [source, heading] of cases) {
      const segments = scanner.scan(source);

      expect(segments.map((segment) => segment.heading)).toEqual([heading]);
      expect(segments.map((segment) => segment.markdown).join('')).toBe(source);
    }
  });
});

describe('FenceAwareMarkdownBlockScanner details depth', () => {
  it.each(InlineDetailsCases.ALL)(
    'makes the walkthrough its own segment with %s',
    (_name, inner) => {
      const source = InlineDetailsCases.wrap(
        '## One\n\nW\n\n',
        'Walkthrough',
        inner,
      );
      const segments = scanner.scan(source);

      expect(segments.map(({ kind }) => kind)).toEqual(['heading', 'details']);
      expect(segments.map(({ markdown }) => markdown).join('')).toBe(source);
    },
  );

  it('counts a tag that follows an unmatched backtick run', () => {
    const source =
      '<details><summary>Walkthrough</summary>\n\nA ` then <details>\n\n</details>\n';
    const segments = scanner.scan(source);

    expect(segments.map(({ kind }) => kind)).toEqual(['preamble']);
  });

  it('counts a real nested block after a code span on the same line', () => {
    const source =
      '<details><summary>Walkthrough</summary>\n\n`x` <details>\ny\n</details>\n\n</details>\n## Two\n';
    const segments = scanner.scan(source);

    expect(segments.map(({ kind }) => kind)).toEqual(['details', 'heading']);
  });
});

describe('FenceAwareMarkdownBlockScanner escaped backticks', () => {
  it('counts a nested block written between escaped backticks', () => {
    const source =
      '## One\n\n<details><summary>Walkthrough</summary>\n\nLiteral \\` <details><summary>Nested</summary> \\`\n\nnested\n\n</details>\n\n</details>\n';
    const segments = scanner.scan(source);

    expect(segments.map(({ kind }) => kind)).toEqual(['heading', 'details']);
    expect(segments.map(({ markdown }) => markdown).join('')).toBe(source);
  });

  it.each([
    [
      'an escaped backtick before a real span',
      'Say \\` then `<details>` here.',
    ],
    ['a double backslash before a span', 'Say \\\\`<details>` here.'],
    ['a closer that follows a backslash', 'Say `<details>\\` here.'],
    ['an escaped run of two backticks', 'Say \\``<details>` here.'],
  ])('keeps the walkthrough its own segment with %s', (_name, inner) => {
    const source = InlineDetailsCases.wrap('## One\n\n', 'Walkthrough', inner);
    const segments = scanner.scan(source);

    expect(segments.map(({ kind }) => kind)).toEqual(['heading', 'details']);
    expect(segments.map(({ markdown }) => markdown).join('')).toBe(source);
  });
});

describe('FenceAwareMarkdownBlockScanner details tag text', () => {
  it.each(['<details/>', '<details-x>'])(
    'keeps a walkthrough with plain %s text as its own segment',
    (text) => {
      const source = `## One\n\n<details><summary>Walkthrough</summary>\n\nUse ${text} here.\n\n</details>\n`;
      const segments = scanner.scan(source);

      expect(segments.map(({ kind }) => kind)).toEqual(['heading', 'details']);
      expect(segments.map(({ markdown }) => markdown).join('')).toBe(source);
    },
  );

  it('balances an uppercase details wrapper into its own segment', () => {
    const source =
      '## One\n\n<DETAILS><summary>Walkthrough</summary>\n\nx\n\n</DETAILS>\n';
    const segments = scanner.scan(source);

    expect(segments.map(({ kind }) => kind)).toEqual(['heading', 'details']);
    expect(segments.map(({ markdown }) => markdown).join('')).toBe(source);
  });
});
