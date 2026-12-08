import { BodyGenerator } from '#src/bodies/__tests__/support/body-generator.js';

const structuredPieces: readonly string[] = [
  'Opened from a branch.\n\n',
  '## What Was Changed\n\n- Add a retry to the upload client.\n- Log each failed attempt.\n\n',
  '## What Was Changed\n\n* Star bullet\n+ Plus bullet\n   - Indented bullet\n    - Nested bullet\n\nTrailing prose.\n\n',
  '## Why Was It Changed\n\nUploads failed on a flaky network.\n\n```mermaid\n## not a heading\n- not a bullet\n```\n\n',
  '## Why Was It Changed   ##\n\nA second reason, kept.\n\n',
  '## OTS Materials\n\n<details><summary>Click to expand</summary>\n\n![shot](https://example.com/a.png)\n\n```json\n{ "ok": true }\n```\n\n</details>\n\n',
  '## OTS Materials\n\nNo wrapper here.\n\n',
  '## OTS Materials\n\n<details><summary>Click to expand</summary>\n\n</details>\n\n',
  '## Ticket Link\n\n- [ref-12](https://tracker.example.com/browse/ref-12)\n',
  '## Ticket Link\n\n- ref-12\n\n',
  '## Ticket Link\n\nhttps://tracker.example.com/browse/ref-12\n\n',
  '## Ticket Link\n\n',
  '## Notes\n\nAdded by hand.\n\n',
  '## Unknown   \n\ncontent\n\n',
  '<details><summary>Logs</summary>\n\n## inside other details\n\n</details>\n\n',
  '<details><summary>Never closed</summary>\n\n## after\n\n',
  '~~~\n## tilde fenced\n~~~\n\n',
  '```\nunclosed fence\n\n## still fenced\n',
  '#### Four hashes\n\n# One hash\n\n',
];

const tangledLines: readonly string[] = [
  '',
  '## What Was Changed',
  '## Why Was It Changed',
  '## OTS Materials',
  '## Ticket Link',
  '## Ticket Link ##',
  '## ',
  '##',
  '### Sub heading',
  '```',
  '~~~',
  '<details>',
  '<details><summary>Click to expand</summary>',
  '</details>',
  '- a bullet',
  '-',
  '- ',
  '* star',
  '    - nested',
  '[ref-1](https://tracker.example.com/ref-1)',
  '[](',
  'plain text',
  '\r',
  '\ttabbed',
  '   ',
];

/** Builds pull request bodies, and bodies that only look like them, from a seed, so a failing case can be replayed. */
export class PullRequestBodyGenerator extends BodyGenerator {
  /** A body assembled from format pieces in a random order, then given a random line-ending style and stray whitespace. */
  structured(): string {
    const pieces = this.shuffled(structuredPieces).filter(
      () => this.next() > 0.25,
    );

    return this.styled(pieces.join(this.pick(['', '\n', '\n\n'])));
  }

  /** Lines drawn from the constructs that trip a scanner, joined at random. */
  tangled(): string {
    const count = 1 + this.int(24);
    const lines = Array.from({ length: count }, () => this.pick(tangledLines));

    return this.styled(lines.join('\n'));
  }
}
