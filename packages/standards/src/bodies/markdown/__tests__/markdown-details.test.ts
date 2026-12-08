import { describe, expect, it } from 'vitest';

import { markdownDetails } from '#src/bodies/markdown/markdown-details.js';

describe('markdownDetails', () => {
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

  it('counts a tag between escaped backticks when matching a wrapper', () => {
    const markdown =
      '<details>\nLiteral \\` <details> \\`\n</details>\nStill inside.\n</details>\nAfter.';

    expect(markdownDetails.matchedDetailsText(markdown)).toBe(
      'Literal \\` <details> \\`\n</details>\nStill inside.',
    );
  });

  it('skips a tag inside a span that follows an escaped backtick', () => {
    const markdown =
      '<details>\nSay \\` then `<details>` here.\n</details>\nAfter.\n</details>';

    expect(markdownDetails.matchedDetailsText(markdown)).toBe(
      'Say \\` then `<details>` here.',
    );
  });

  it('runs to the end of the text when nothing closes the wrapper', () => {
    const markdown = '<details><summary>Open</summary>Inside.';
    const { start, end } = markdownDetails.detailsRange(markdown);

    expect(markdown.slice(start, end)).toBe('Inside.');
  });
});
