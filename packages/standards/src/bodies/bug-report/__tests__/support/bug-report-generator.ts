import { BodyGenerator } from '#src/bodies/__tests__/support/body-generator.js';

const structuredPieces: readonly string[] = [
  'Carried over from the old tracker.\n\n',
  '## Symptom\n\nThe export button does nothing.\n\n',
  '## Environment\n\nStaging, build 4.2.0.\n\n',
  '## Steps To Reproduce\n\n1. Open the list.\n2. Click Export.\n\n> [!CAUTION]\n> **Trap for QA:** it works unfiltered.\n\n',
  '## Expected vs Actual\n\n**Expected:** A file.\n**Actual:** Nothing.\n\n',
  '## Root Cause\n\nThe handler reads the wrong query.\n\n',
  '## Fixed When\n\n- [ ] Export downloads rows.\n- [x] A test covers it.\n\nSome prose between.\n\n- [ ] Third item.\n\n',
  '## Evidence\n\n![Before](./before.png)\n\n',
  '## Evidence   ##\n\nA second evidence section, kept.\n\n',
  '## Notes\n\nA fence follows.\n\n```md\n## Symptom\n- [ ] not an item\n```\n\n',
  '## Unknown   \n\ncontent\n\n',
  '<details><summary>Reproduction Notes</summary>\n\nCall the endpoint.\n\n```ts\n## inside a fence\n```\n\n</details>\n\n',
  '  <details>\n  <summary>reproduction notes</summary>\n\nindented\n\n</details>\n\n',
  '<details>\n<summary>LLM Context</summary>\n<!-- flight-rules:metadata -->\n\n```yaml\nkind: bug\nlabels:\n  - a\n```\n\n</details>\n',
  '<details>\n<summary>LLM Context</summary>\n<!-- flight-rules:metadata -->\n\n```yaml\nsize: [unclosed\n```\n\n</details>\n',
  '<details><summary>Logs</summary>\n\n## inside other details\n\n</details>\n\n',
  '<details><summary>Never closed</summary>\n\n## after\n\n',
  '~~~\n## tilde fenced\n~~~\n\n',
  '```\nunclosed fence\n\n## still fenced\n',
  '#### Four hashes\n\n# One hash\n\n',
];

const tangledLines: readonly string[] = [
  '',
  '## Symptom',
  '## Steps To Reproduce',
  '## Expected vs Actual',
  '## Fixed When',
  '## Fixed When ##',
  '## ',
  '##',
  '### Sub heading',
  '```',
  '```yaml',
  '~~~',
  '<details>',
  '<details><summary>Reproduction Notes</summary>',
  '<summary>LLM Context</summary>',
  '</details>',
  '- [ ] an item',
  '- [X] done item',
  '  - [ ] nested item',
  'plain text',
  '\r',
  '\ttabbed',
  '   ',
];

/** Builds bug reports, and bodies that only look like them, from a seed, so a failing case can be replayed. */
export class BugReportGenerator extends BodyGenerator {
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
