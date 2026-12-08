import { describe, expect, it } from 'vitest';

import { markdownDetails } from '#src/bodies/markdown/markdown-details.js';

describe('markdownDetails', () => {
  it('reads the text under a section heading', () => {
    expect(markdownDetails.subsectionText('## Why\n\nA reason.\n')).toBe(
      'A reason.',
    );
  });

  it('reads the text inside a details wrapper after its summary', () => {
    expect(
      markdownDetails.detailsText(
        '## Notes\n\n<details><summary>Open</summary>\n\nInside.\n\n</details>\n\nAfter.\n',
      ),
    ).toBe('Inside.');
  });

  it('starts after the opening tag when there is no summary', () => {
    const markdown = '<details>\nInside.\n</details>';
    const { start, end } = markdownDetails.detailsRange(markdown);

    expect(markdown.slice(start, end)).toBe('\nInside.\n');
  });

  it('runs to the end of the text when nothing closes the wrapper', () => {
    const markdown = '<details><summary>Open</summary>Inside.';
    const { start, end } = markdownDetails.detailsRange(markdown);

    expect(markdown.slice(start, end)).toBe('Inside.');
  });
});
