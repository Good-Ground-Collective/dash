import { describe, expect, it } from 'vitest';

import { GrowthTimer } from '#src/bodies/__tests__/support/growth-timer.js';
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

  it('scans many unclosed details lines in linear time', () => {
    expect(
      GrowthTimer.ratio((size) => {
        const markdown = '<details\n'.repeat(size);

        scanner.scan(markdown);
      }, 4000),
    ).toBeLessThan(8);
  });

  it('keeps every byte of many unclosed details lines', () => {
    const markdown = '<details\n'.repeat(50);

    expect(
      scanner
        .scan(markdown)
        .map(({ markdown }) => markdown)
        .join(''),
    ).toBe(markdown);
  });

  it('scans a heading with a long run of spaces in linear time', () => {
    const heading = (size: number) => `## a${' '.repeat(size)}b`;

    expect(scanner.scan(heading(10))[0]?.heading).toBe(`a${' '.repeat(10)}b`);
    expect(
      GrowthTimer.ratio((size) => {
        scanner.scan(heading(size));
      }, 8000),
    ).toBeLessThan(8);
  });
});
