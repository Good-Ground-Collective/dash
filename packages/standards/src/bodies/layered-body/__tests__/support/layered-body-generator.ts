const structuredPieces: readonly string[] = [
  'Carried over from the old tracker.\n\n',
  '## Problem Statement\n\nUsers lose their place.\n\n',
  '## Solution\n\nKeep the offset.\n\n',
  '## Acceptance Criteria\n\n- [ ] Survives a reload.\n- [x] A test covers it.\n\nSome prose between.\n\n- [ ] Third item.\n\n',
  '## High-level technical writeup\n\n**Context:** epic #12\n\nStore it.\n\n### Decisions\n\n- Session storage.\n\n### Deferred\n\n- Sync.\n\n',
  '## Notes\n\nA fence follows.\n\n```md\n## Not a heading\n- [ ] not an item\n```\n\n',
  '## Notes\n\nDuplicate heading, kept.\n\n',
  '## Unknown   \n\ncontent\n\n',
  '<details><summary>Guided Walkthrough</summary>\n\n1. Read it.\n\n```ts\n## inside a fence\n```\n\n</details>\n\n',
  '<details>\n<summary>LLM Context</summary>\n<!-- flight-rules:metadata -->\n\n```yaml\nsize: ticket\nlabels:\n  - a\n```\n\n</details>\n',
  '<details>\n<summary>LLM Context</summary>\n<!-- flight-rules:metadata -->\n\n```yaml\nsize: [unclosed\n```\n\n</details>\n',
  '<details><summary>Logs</summary>\n\n## inside other details\n\n</details>\n\n',
  '<details><summary>Never closed</summary>\n\n## after\n\n',
  '~~~\n## tilde fenced\n~~~\n\n',
  '```\nunclosed fence\n\n## still fenced\n',
  '#### Four hashes\n\n# One hash\n\n',
];

const tangledLines: readonly string[] = [
  '',
  '## Problem Statement',
  '## Solution',
  '## Acceptance Criteria',
  '## ',
  '##',
  '### Decisions',
  '```',
  '```yaml',
  '~~~',
  '<details>',
  '<details><summary>Guided Walkthrough</summary>',
  '<summary>LLM Context</summary>',
  '</details>',
  '- [ ] an item',
  '- [X] done item',
  '  - [ ] nested item',
  '**Context:** here',
  'plain text',
  '\r',
  '\ttabbed',
  '   ',
];

/** Builds layered bodies, and bodies that only look like them, from a seed, so a failing case can be replayed. */
export class LayeredBodyGenerator {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
  }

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

  private next(): number {
    this.state = (Math.imul(this.state, 1664525) + 1013904223) >>> 0;

    return this.state / 0x100000000;
  }

  private int(limit: number): number {
    return Math.floor(this.next() * limit);
  }

  private pick(items: readonly string[]): string {
    return items[this.int(items.length)] ?? '';
  }

  private shuffled(items: readonly string[]): string[] {
    const copy = [...items];

    for (let index = copy.length - 1; index > 0; index -= 1) {
      const other = this.int(index + 1);
      const held = copy[index] ?? '';

      copy[index] = copy[other] ?? '';
      copy[other] = held;
    }

    return copy;
  }

  private styled(markdown: string): string {
    let styled = markdown;

    if (this.next() > 0.6) {
      const mixed = this.next() > 0.8;

      styled = styled.replace(/\n/g, () =>
        mixed && this.next() > 0.5 ? '\n' : '\r\n',
      );
    }

    if (this.next() > 0.7) {
      styled = styled.replace(/\r?\n/g, (match) =>
        this.next() > 0.7 ? `  \t${match}` : match,
      );
    }

    if (this.next() > 0.6) styled = styled.trimEnd();

    if (this.next() > 0.8) styled = `\n\n${styled}`;

    return styled;
  }
}
