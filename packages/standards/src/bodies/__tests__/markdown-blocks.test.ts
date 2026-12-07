import { describe, expect, it } from 'vitest';

import { FenceAwareMarkdownBlocks } from '#src/bodies/markdown-blocks.js';

const scanner = new FenceAwareMarkdownBlocks({
  headingLevel: 2,
  detailsSummaries: [/walkthrough/i],
});

describe('FenceAwareMarkdownBlocks', () => {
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
});
