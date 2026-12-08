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

  /** Like `detailsRange`, but the wrapper is the first `<details>` in the text and ends at its own `</details>`, counting nested `<details>` blocks, so text after it is outside the range. The end is the end of the text when nothing closes it. The scan reads the text once from left to right. */
  matchedDetailsRange(markdown: string): DetailsRange {
    const opening = this.nextTag(markdown, 0, openTag);
    const openEnd = markdown.indexOf('>', opening === -1 ? 0 : opening);
    const bodyStart = openEnd === -1 ? markdown.length : openEnd + 1;
    let depth = 1;
    let end = markdown.length;
    let cursor = bodyStart;
    let firstNested = -1;

    while (cursor < markdown.length) {
      const next = markdown.indexOf('<', cursor);

      if (next === -1) break;

      if (this.tagAt(markdown, next, closeTag)) {
        depth -= 1;

        if (depth === 0) {
          end = next;
          break;
        }
      } else if (this.opensDetails(markdown, next)) {
        if (firstNested === -1) firstNested = next;

        depth += 1;
      }

      cursor = next + 1;
    }

    const summary = this.nextTag(markdown, bodyStart, summaryClose);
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
