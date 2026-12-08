import { MarkdownLines } from '#src/bodies/markdown/markdown-lines.js';

/** Reads the text of a section, for every format that has them. */
export interface MarkdownSections {
  subsectionText(markdown: string): string;
}

export class HeadingMarkdownSections implements MarkdownSections {
  /** The text under the heading line of a section. */
  subsectionText(markdown: string): string {
    return MarkdownLines.split(markdown).slice(1).join('').trim();
  }
}

export const markdownSections: MarkdownSections = new HeadingMarkdownSections();
