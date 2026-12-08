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
    const end = this.scan.lastClosingDetails(markdown);

    return { start, end: end < start ? markdown.length : end };
  }

  /** The text of the leading `<details>` wrapper, matched to its own closing tag. */
  matchedDetailsText(markdown: string): string {
    const { start, end } = this.matchedDetailsRange(markdown);

    return markdown.slice(start, end).trim();
  }

  /** Like `detailsRange`, but the wrapper is the first `<details>` in the text and ends at its own `</details>`, counting nested `<details>` blocks, so text after it is outside the range. Tags inside inline code spans (within one line) and inside fenced code are not tags. When the tags never balance, the wrapper ends at the last `</details>` after its opening tag, or at the end of the text when there is none. It runs in one pass over the text, whose cost is linear in its length. */
  matchedDetailsRange(markdown: string): DetailsRange {
    const opening = this.nextOpening(markdown);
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

      const spans = this.scan.codeSpans(content, from);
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

          if (this.scan.closesDetails(content, index)) {
            depth -= 1;

            if (depth === 0) end = at;
          } else if (this.scan.opensDetails(content, index)) {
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
      const last = this.scan.lastClosingDetails(markdown);

      end = last < bodyStart ? markdown.length : last;
    }

    const summaryUsable =
      summary !== -1 &&
      summary < end &&
      (firstNested === -1 || summary < firstNested);
    const start = summaryUsable ? summary + summaryClose.length : bodyStart;

    return { start, end: Math.max(start, end) };
  }

  private tagAt(markdown: string, index: number, tag: string): boolean {
    return markdown.slice(index, index + tag.length).toLowerCase() === tag;
  }

  private nextOpening(markdown: string): number {
    let cursor = 0;

    while (cursor < markdown.length) {
      const next = markdown.indexOf('<', cursor);

      if (next === -1) return -1;
      if (this.scan.opensDetails(markdown, next)) return next;

      cursor = next + 1;
    }

    return -1;
  }
}

export const markdownDetails: MarkdownDetails = new SummaryMarkdownDetails();
