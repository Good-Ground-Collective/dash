/** Where the text of a `<details>` block starts and ends in the markdown. */
export type DetailsRange = { start: number; end: number };

/** Reads the text of a `<details>` wrapper, for every format that has them. */
export interface MarkdownDetails {
  detailsText(markdown: string): string;
  detailsRange(markdown: string): DetailsRange;
}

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
}

export const markdownDetails: MarkdownDetails = new SummaryMarkdownDetails();
