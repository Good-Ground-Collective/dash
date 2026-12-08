/** Text a walkthrough or reproduction-notes block can hold, with `<details>` tags written as code. Each case is the inner text of the block. */
const cases: readonly (readonly [string, string])[] = [
  ['a single tag mid-sentence', 'Match lines that start with `<details>`.'],
  [
    'a tag in a list item and a numbered step',
    '- Skip `<details>` blocks.\n\n1. Find the `<details>` line.\n2. Stop.',
  ],
  [
    'an opener and summary in one span with no close',
    'Write `<details><summary>Click to expand</summary>` first.',
  ],
  ['a lone closing tag in a span', 'End the block with `</details>`.'],
  [
    'a balanced span',
    'Wrap it as `<details><summary>X</summary>body</details>` here.',
  ],
  [
    'a longer backtick run holding backticks',
    'Fence it with `` ````yaml```` `` near `<details>`.',
  ],
  [
    'a tag in a fenced block',
    'Example:\n\n```html\n<details>\n<summary>Open</summary>\n```\n\nDone.',
  ],
  [
    'an unmatched backtick before a mention',
    'A stray `` run and a `<details>` mention.',
  ],
];

/** The cases as a test table, and a body that wraps a case in a `<details>` block. */
export class InlineDetailsCases {
  static readonly ALL = cases;

  static wrap(lead: string, summary: string, inner: string): string {
    return `${lead}<details><summary>${summary}</summary>\n\n${inner}\n\n</details>\n`;
  }
}
