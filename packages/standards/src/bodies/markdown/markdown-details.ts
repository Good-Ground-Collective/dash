import { LineScan } from '#src/bodies/markdown/line-scan.js';
import { MarkdownFence } from '#src/bodies/markdown/markdown-fence.js';
import { MarkdownLines } from '#src/bodies/markdown/markdown-lines.js';

/** Where the text of a `<details>` block starts and ends in the markdown. */
export type DetailsRange = { start: number; end: number };

/** Reads the text of a `<details>` wrapper, for every format that has them. */
export interface MarkdownDetails {
  detailsText(markdown: string): string;
  detailsRange(markdown: string): DetailsRange;
  matchedDetailsText(markdown: string): string;
  matchedDetailsRange(markdown: string): DetailsRange;
}

const openTag = '<details';
const closeTag = '</details>';
const summaryClose = '</summary>';

export class SummaryMarkdownDetails implements MarkdownDetails {
  private readonly scan = new LineScan();

  detailsText(markdown: string): string {
    const { start, end } = this.detailsRange(markdown);

    return markdown.slice(start, end).trim();
  }

  /** The offsets of the text inside a `<details>` block: after its `</summary>` (or its opening tag when it has no summary) up to the last `</details>`, or the end of the text when none closes it. */
  detailsRange(markdown: string): DetailsRange {
    const afterSummary = markdown.search(/<\/summary>/i);
    const start =
      afterSummary === -1
        ? markdown.indexOf('>') + 1
        : afterSummary + '</summary>'.length;
    const end = markdown.lastIndexOf('</details>');

    return { start, end: end < start ? markdown.length : end };
  }

  /** The text of the leading `<details>` wrapper, matched to its own closing tag. */
  matchedDetailsText(markdown: string): string {
    const { start, end } = this.matchedDetailsRange(markdown);

    return markdown.slice(start, end).trim();
  }

  /** Like `detailsRange`, but the wrapper is the first `<details>` in the text and ends at its own `</details>`, counting nested `<details>` blocks, so text after it is outside the range. Tags inside inline code spans (within one line) and inside fenced code are not tags. When the tags never balance, the wrapper ends at the last `</details>` after its opening tag, or at the end of the text when there is none. It runs in one pass over the text, whose cost is linear in its length. */
  matchedDetailsRange(markdown: string): DetailsRange {
    const opening = this.nextTag(markdown, 0, openTag);
    const openEnd = markdown.indexOf('>', opening === -1 ? 0 : opening);
    const bodyStart = openEnd === -1 ? markdown.length : openEnd + 1;
    const fence = new MarkdownFence();
    let depth = 1;
    let end = -1;
    let offset = 0;
    let summary = -1;
    let firstNested = -1;

    for (const line of MarkdownLines.split(markdown)) {
      const lineStart = offset;

      offset += line.length;

      if (offset <= bodyStart) continue;

      const content = MarkdownLines.content(line);
      const from = Math.max(0, bodyStart - lineStart);

      if (from === 0 && fence.consume(content)) continue;

      const spans = this.codeSpans(content, from);
      let index = from;

      while (index < content.length && end === -1) {
        const char = this.scan.at(content, index);

        if (char === '`') {
          index =
            spans.get(index) ?? index + this.scan.run(content, index, '`');
          continue;
        }

        if (char === '<') {
          const at = lineStart + index;

          if (this.tagAt(content, index, closeTag)) {
            depth -= 1;

            if (depth === 0) end = at;
          } else if (this.opensDetails(content, index)) {
            if (firstNested === -1) firstNested = at;

            depth += 1;
          } else if (
            summary === -1 &&
            this.tagAt(content, index, summaryClose)
          ) {
            summary = at;
          }
        }

        index += 1;
      }

      if (end !== -1) break;
    }

    if (end === -1) {
      const last = markdown.lastIndexOf(closeTag);

      end = last < bodyStart ? markdown.length : last;
    }

    const summaryUsable =
      summary !== -1 &&
      summary < end &&
      (firstNested === -1 || summary < firstNested);
    const start = summaryUsable ? summary + summaryClose.length : bodyStart;

    return { start, end: Math.max(start, end) };
  }

  /** For each backtick run in the line from `from` that is followed by a run of the same length, the index just past that closing run. */
  private codeSpans(content: string, from: number): Map<number, number> {
    const runs: { start: number; length: number }[] = [];
    let index = from;

    while (index < content.length) {
      if (this.scan.at(content, index) === '`') {
        const length = this.scan.run(content, index, '`');

        runs.push({ start: index, length });
        index += length;
      } else {
        index += 1;
      }
    }

    const spans = new Map<number, number>();
    const nextStart = new Map<number, number>();

    for (let position = runs.length - 1; position >= 0; position -= 1) {
      const { start, length } = runs[position] ?? { start: 0, length: 0 };
      const closer = nextStart.get(length);

      if (closer !== undefined) spans.set(start, closer + length);

      nextStart.set(length, start);
    }

    return spans;
  }

  private tagAt(markdown: string, index: number, tag: string): boolean {
    return markdown.slice(index, index + tag.length).toLowerCase() === tag;
  }

  private opensDetails(markdown: string, index: number): boolean {
    if (!this.tagAt(markdown, index, openTag)) return false;

    const after = markdown.charAt(index + openTag.length);

    return after === '' || after === '>' || /\s/.test(after);
  }

  private nextTag(markdown: string, from: number, tag: string): number {
    let cursor = from;

    while (cursor < markdown.length) {
      const next = markdown.indexOf('<', cursor);

      if (next === -1) return -1;
      if (this.tagAt(markdown, next, tag)) return next;

      cursor = next + 1;
    }

    return -1;
  }
}

export const markdownDetails: MarkdownDetails = new SummaryMarkdownDetails();
